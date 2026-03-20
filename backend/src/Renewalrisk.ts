import { Router, Request, Response } from "express";
import { pool } from "./db";

export const router = Router();

// POST /api/v1/properties/:propertyId/renewal-risk/calculate
router.post(
  "/properties/:propertyId/renewal-risk/calculate",
  async (req: Request, res: Response) => {
    const { propertyId } = req.params;

    // 1. Validate property exists
    const propertyCheck = await pool.query(
      `SELECT id FROM properties WHERE id = $1 AND status = 'active'`,
      [propertyId],
    );
    if (propertyCheck.rowCount === 0) {
      res.status(404).json({ error: "Property not found" });
      return;
    }

    // 2. Fetch all active residents with their active lease and latest unit pricing
    const residentsResult = await pool.query(
      `
      SELECT
        r.id                  AS resident_id,
        r.first_name || ' ' || r.last_name AS name,
        r.unit_id,
        l.id                  AS lease_id,
        l.monthly_rent,
        l.lease_end_date,
        (l.lease_end_date::date - CURRENT_DATE) AS days_to_expiry,
        up.market_rent
      FROM residents r
      JOIN leases l
        ON l.resident_id = r.id
       AND l.property_id  = $1
       AND l.status       = 'active'
      JOIN LATERAL (
        SELECT market_rent
        FROM   unit_pricing
        WHERE  unit_id      = r.unit_id
        ORDER BY effective_date DESC
        LIMIT  1
      ) up ON TRUE
      WHERE r.property_id = $1
        AND r.status      = 'active'
      `,
      [propertyId],
    );

    if (residentsResult.rowCount === 0) {
      res
        .status(404)
        .json({ error: "No active residents found for this property" });
      return;
    }

    const residents = residentsResult.rows;

    // 3. Fetch delinquency flags (any late_fee in the last 6 months)
    const delinquencyResult = await pool.query(
      `
      SELECT DISTINCT resident_id
      FROM   resident_ledger
      WHERE  property_id      = $1
        AND  charge_code      = 'late_fee'
        AND  transaction_date >= CURRENT_DATE - INTERVAL '6 months'
      `,
      [propertyId],
    );
    const delinquentIds = new Set(
      delinquencyResult.rows.map((r: { resident_id: string }) => r.resident_id),
    );

    // 4. Fetch renewal offer flags
    const offersResult = await pool.query(
      `
      SELECT DISTINCT resident_id
      FROM   renewal_offers
      WHERE  property_id = $1
      `,
      [propertyId],
    );
    const hasOfferIds = new Set(
      offersResult.rows.map((r: { resident_id: string }) => r.resident_id),
    );

    // 5. Calculate scores
    const calculatedAt = new Date();
    const scoredResidents = [];
    const tierCounts = { high: 0, medium: 0, low: 0 };

    for (const resident of residents) {
      const daysToExpiry: number = Number(resident.days_to_expiry);
      const monthlyRent: number = Number(resident.monthly_rent);
      const marketRent: number = Number(resident.market_rent);
      const isDelinquent: boolean = delinquentIds.has(resident.resident_id);
      const hasOffer: boolean = hasOfferIds.has(resident.resident_id);

      // --- Signal scores ---
      let daysScore: number;
      if (daysToExpiry <= 90) daysScore = 100;
      else if (daysToExpiry <= 180) daysScore = 50;
      else daysScore = 10;

      const delinquencyScore = isDelinquent ? 100 : 0;
      const noOfferScore = hasOffer ? 0 : 100;

      const rentGapPct = ((marketRent - monthlyRent) / monthlyRent) * 100;
      let rentGapScore: number;
      if (rentGapPct >= 10) rentGapScore = 100;
      else if (rentGapPct >= 5) rentGapScore = 50;
      else rentGapScore = 0;

      // --- Base score ---
      let score =
        daysScore * 0.4 +
        delinquencyScore * 0.25 +
        noOfferScore * 0.2 +
        rentGapScore * 0.15;

      // --- Interaction bonuses ---
      if (isDelinquent && !hasOffer) score += 10;
      if (daysToExpiry <= 30 && rentGapPct >= 10) score += 15;
      if (isDelinquent && daysToExpiry <= 60) score += 10;

      // Cap at 100
      score = Math.min(Math.round(score), 100);

      // --- Risk tier ---
      const riskTier: "high" | "medium" | "low" =
        score >= 70 ? "high" : score >= 40 ? "medium" : "low";

      tierCounts[riskTier]++;

      // 6. Upsert into renewal_risk_scores
      await pool.query(
        `
        INSERT INTO renewal_risk_scores
          (property_id, resident_id, lease_id, risk_score, risk_tier,
           days_to_expiry, is_delinquent, has_renewal_offer, rent_gap_pct, calculated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        `,
        [
          propertyId,
          resident.resident_id,
          resident.lease_id,
          score,
          riskTier,
          daysToExpiry,
          isDelinquent,
          hasOffer,
          rentGapPct.toFixed(2),
          calculatedAt,
        ],
      );

      scoredResidents.push({
        residentId: resident.resident_id,
        name: resident.name,
        unitId: resident.unit_id,
        riskScore: score,
        riskTier,
        daysToExpiry,
        signals: {
          daysToExpiryDays: daysToExpiry,
          paymentHistoryDelinquent: isDelinquent,
          noRenewalOfferYet: !hasOffer,
          rentGrowthAboveMarket: rentGapPct >= 10,
        },
      });
    }

    // 7. Sort: high → medium → low, then by score desc
    scoredResidents.sort((a, b) => {
      const tierOrder = { high: 0, medium: 1, low: 2 };
      const tierDiff = tierOrder[a.riskTier] - tierOrder[b.riskTier];
      return tierDiff !== 0 ? tierDiff : b.riskScore - a.riskScore;
    });

    res.status(200).json({
      propertyId,
      calculatedAt: calculatedAt.toISOString(),
      totalResidents: scoredResidents.length,
      riskTiers: tierCounts,
      residents: scoredResidents,
    });
  },
);

// POST /api/v1/properties/:propertyId/residents/:residentId/trigger-renewal
router.post(
  "/properties/:propertyId/residents/:residentId/trigger-renewal",
  async (req: Request, res: Response) => {
    const { propertyId, residentId } = req.params;
    const MOCK_RMS_URL = process.env.MOCK_RMS_URL;

    if (!MOCK_RMS_URL) {
      res.status(500).json({ error: "MOCK_RMS_URL is not configured" });
      return;
    }

    // Look up the latest risk score for this resident
    const scoreResult = await pool.query(
      `SELECT risk_score, risk_tier, days_to_expiry
       FROM renewal_risk_scores
       WHERE property_id = $1 AND resident_id = $2
       ORDER BY calculated_at DESC
       LIMIT 1`,
      [propertyId, residentId],
    );

    if (scoreResult.rowCount === 0) {
      res
        .status(404)
        .json({
          error:
            "No risk score found for this resident. Run the calculation first.",
        });
      return;
    }

    const { risk_score, risk_tier, days_to_expiry } = scoreResult.rows[0];

    const payload = {
      event: "renewal.risk_flagged",
      eventId: `evt-${Math.random().toString(36).slice(2, 10)}`,
      timestamp: new Date().toISOString(),
      propertyId,
      residentId,
      data: {
        riskScore: risk_score,
        riskTier: risk_tier,
        daysToExpiry: days_to_expiry,
      },
    };

    const rmsRes = await fetch(MOCK_RMS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!rmsRes.ok) {
      const text = await rmsRes.text().catch(() => "");
      res
        .status(502)
        .json({
          error: `Mock RMS responded with ${rmsRes.status}`,
          detail: text,
        });
      return;
    }

    res.status(200).json({ success: true, eventId: payload.eventId });
  },
);
