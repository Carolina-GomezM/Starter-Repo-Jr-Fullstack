import { useState, useCallback } from "react";
import { useParams, Link } from "react-router-dom";

// ─── Types ────────────────────────────────────────────────────────────────────

interface RiskSignals {
  daysToExpiryDays: number;
  paymentHistoryDelinquent: boolean;
  noRenewalOfferYet: boolean;
  rentGrowthAboveMarket: boolean;
}

interface ResidentRisk {
  residentId: string;
  name: string;
  unitId: string;
  riskScore: number;
  riskTier: "high" | "medium" | "low";
  daysToExpiry: number;
  signals: RiskSignals;
}

interface RiskData {
  propertyId: string;
  calculatedAt: string;
  totalResidents: number;
  riskTiers: { high: number; medium: number; low: number };
  residents: ResidentRisk[];
}

type SortField = "riskScore" | "daysToExpiry" | "name";
type SortDir = "asc" | "desc";
type TierFilter = "all" | "high" | "medium" | "low";

// ─── Constants ────────────────────────────────────────────────────────────────

const API_URL = import.meta.env.VITE_API_URL || "";

const TIER_CONFIG = {
  high: {
    label: "HIGH",
    color: "#e53e3e",
    bg: "rgba(229,62,62,0.12)",
    border: "#e53e3e55",
  },
  medium: {
    label: "MED",
    color: "#d69e2e",
    bg: "rgba(214,158,46,0.12)",
    border: "#d69e2e55",
  },
  low: {
    label: "LOW",
    color: "#38a169",
    bg: "rgba(56,161,105,0.12)",
    border: "#38a16955",
  },
};

// ─── Sub-components ───────────────────────────────────────────────────────────

function ScoreBar({
  score,
  tier,
}: {
  score: number;
  tier: "high" | "medium" | "low";
}) {
  const color = TIER_CONFIG[tier].color;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <div
        style={{
          width: 80,
          height: 6,
          background: "rgba(255,255,255,0.08)",
          borderRadius: 3,
          overflow: "hidden",
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: `${score}%`,
            height: "100%",
            background: color,
            borderRadius: 3,
            transition: "width 0.6s ease",
          }}
        />
      </div>
      <span
        style={{
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 13,
          color,
          fontWeight: 600,
          minWidth: 26,
        }}
      >
        {score}
      </span>
    </div>
  );
}

function TierBadge({ tier }: { tier: "high" | "medium" | "low" }) {
  const cfg = TIER_CONFIG[tier];
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        padding: "2px 8px",
        borderRadius: 3,
        background: cfg.bg,
        border: `1px solid ${cfg.border}`,
        fontFamily: "'IBM Plex Mono', monospace",
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: "0.08em",
        color: cfg.color,
      }}
    >
      <span
        style={{
          width: 5,
          height: 5,
          borderRadius: "50%",
          background: cfg.color,
          flexShrink: 0,
        }}
      />
      {cfg.label}
    </span>
  );
}

function SignalRow({
  active,
  label,
  description,
}: {
  active: boolean;
  label: string;
  description: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        padding: "7px 0",
        borderBottom: "1px solid rgba(255,255,255,0.04)",
        opacity: active ? 1 : 0.35,
      }}
    >
      <span
        style={{
          marginTop: 2,
          width: 14,
          height: 14,
          borderRadius: "50%",
          flexShrink: 0,
          background: active ? "#e53e3e" : "rgba(255,255,255,0.15)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 9,
          color: "#fff",
          fontWeight: 700,
        }}
      >
        {active ? "!" : "·"}
      </span>
      <div>
        <div
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: active ? "#f7fafc" : "#718096",
            marginBottom: 1,
          }}
        >
          {label}
        </div>
        <div style={{ fontSize: 11, color: "#718096" }}>{description}</div>
      </div>
    </div>
  );
}

function StatCard({
  value,
  label,
  color,
}: {
  value: number | string;
  label: string;
  color?: string;
}) {
  return (
    <div
      style={{
        padding: "16px 20px",
        background: "rgba(255,255,255,0.03)",
        border: "1px solid rgba(255,255,255,0.08)",
        borderRadius: 6,
        minWidth: 100,
      }}
    >
      <div
        style={{
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 28,
          fontWeight: 700,
          color: color || "#f7fafc",
          lineHeight: 1,
        }}
      >
        {value}
      </div>
      <div
        style={{
          fontSize: 11,
          color: "#718096",
          marginTop: 6,
          letterSpacing: "0.06em",
          textTransform: "uppercase",
        }}
      >
        {label}
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

function RenewalRiskPage() {
  const { propertyId } = useParams<{ propertyId: string }>();

  const [data, setData] = useState<RiskData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [tierFilter, setTierFilter] = useState<TierFilter>("all");
  const [sortField, setSortField] = useState<SortField>("riskScore");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [triggerStates, setTriggerStates] = useState<
    Record<string, "idle" | "loading" | "success" | "error">
  >({});

  const triggerRenewal = useCallback(
    async (e: React.MouseEvent, residentId: string) => {
      e.stopPropagation(); // don't expand/collapse the row
      setTriggerStates((s) => ({ ...s, [residentId]: "loading" }));
      try {
        const res = await fetch(
          `${API_URL}/api/v1/properties/${propertyId}/residents/${residentId}/trigger-renewal`,
          { method: "POST" },
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || `Server error ${res.status}`);
        }
        setTriggerStates((s) => ({ ...s, [residentId]: "success" }));
        // Reset back to idle after 3s
        setTimeout(
          () => setTriggerStates((s) => ({ ...s, [residentId]: "idle" })),
          3000,
        );
      } catch {
        setTriggerStates((s) => ({ ...s, [residentId]: "error" }));
        setTimeout(
          () => setTriggerStates((s) => ({ ...s, [residentId]: "idle" })),
          3000,
        );
      }
    },
    [propertyId],
  );

  const calculate = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `${API_URL}/api/v1/properties/${propertyId}/renewal-risk/calculate`,
        { method: "POST" },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Server error ${res.status}`);
      }
      const json: RiskData = await res.json();
      setData(json);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, [propertyId]);

  function toggleSort(field: SortField) {
    if (sortField === field) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortField(field);
      setSortDir("desc");
    }
  }

  const displayedResidents = data
    ? [...data.residents]
        .filter((r) => tierFilter === "all" || r.riskTier === tierFilter)
        .sort((a, b) => {
          let diff = 0;
          if (sortField === "riskScore") diff = a.riskScore - b.riskScore;
          if (sortField === "daysToExpiry")
            diff = a.daysToExpiry - b.daysToExpiry;
          if (sortField === "name") diff = a.name.localeCompare(b.name);
          return sortDir === "desc" ? -diff : diff;
        })
    : [];

  // ── Shared styles ──
  const thBase: React.CSSProperties = {
    padding: "10px 16px",
    textAlign: "left",
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: "0.1em",
    textTransform: "uppercase",
    color: "#718096",
    borderBottom: "1px solid rgba(255,255,255,0.08)",
    whiteSpace: "nowrap",
  };
  const thSortable: React.CSSProperties = {
    ...thBase,
    cursor: "pointer",
    userSelect: "none",
  };
  const td: React.CSSProperties = {
    padding: "12px 16px",
    fontSize: 13,
    color: "#e2e8f0",
    borderBottom: "1px solid rgba(255,255,255,0.05)",
    verticalAlign: "middle",
  };

  function SortIcon({ field }: { field: SortField }) {
    if (sortField !== field)
      return <span style={{ opacity: 0.25, marginLeft: 4 }}>⇅</span>;
    return (
      <span style={{ color: "#63b3ed", marginLeft: 4 }}>
        {sortDir === "desc" ? "↓" : "↑"}
      </span>
    );
  }

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600;700&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap');
        .risk-row:hover { background: rgba(255,255,255,0.025) !important; }
        .risk-row-expanded { background: rgba(99,179,237,0.04) !important; }
        .filter-btn {
          padding: 5px 12px; border-radius: 4px;
          border: 1px solid rgba(255,255,255,0.12);
          background: transparent; color: #a0aec0;
          font-family: 'IBM Plex Mono', monospace;
          font-size: 11px; font-weight: 600; letter-spacing: 0.08em;
          cursor: pointer; transition: all 0.15s;
        }
        .filter-btn:hover { border-color: rgba(255,255,255,0.25); color: #e2e8f0; }
        .filter-btn-active-all    { background: rgba(255,255,255,0.08) !important; color: #f7fafc !important; border-color: rgba(255,255,255,0.2) !important; }
        .filter-btn-active-high   { background: rgba(229,62,62,0.15)  !important; color: #fc8181 !important; border-color: #e53e3e55 !important; }
        .filter-btn-active-medium { background: rgba(214,158,46,0.15) !important; color: #f6ad55 !important; border-color: #d69e2e55 !important; }
        .filter-btn-active-low    { background: rgba(56,161,105,0.15) !important; color: #68d391 !important; border-color: #38a16955 !important; }
        .calc-btn {
          display: inline-flex; align-items: center; gap: 8px;
          padding: 10px 20px; background: #2b6cb0;
          border: 1px solid #3182ce; color: #fff; border-radius: 5px;
          font-family: 'IBM Plex Sans', sans-serif;
          font-size: 13px; font-weight: 600;
          cursor: pointer; transition: background 0.15s, transform 0.1s;
        }
        .calc-btn:hover:not(:disabled) { background: #3182ce; }
        .calc-btn:active:not(:disabled) { transform: scale(0.98); }
        .calc-btn:disabled { opacity: 0.5; cursor: not-allowed; }
        .spinner {
          width: 14px; height: 14px;
          border: 2px solid rgba(255,255,255,0.3);
          border-top-color: #fff; border-radius: 50%;
          animation: spin 0.7s linear infinite;
        }
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>

      <div
        style={{
          minHeight: "100vh",
          background: "#0d1117",
          fontFamily: "'IBM Plex Sans', sans-serif",
        }}
      >
        <div style={{ maxWidth: 1100, margin: "0 auto", padding: "32px 24px" }}>
          {/* ── Breadcrumb ── */}
          <div style={{ marginBottom: 20, fontSize: 12, color: "#4a5568" }}>
            <Link to="/" style={{ color: "#718096", textDecoration: "none" }}>
              Properties
            </Link>
            <span style={{ margin: "0 8px" }}>›</span>
            <span style={{ color: "#a0aec0" }}>Renewal Risk</span>
          </div>

          {/* ── Header ── */}
          <div
            style={{
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 16,
              marginBottom: 28,
            }}
          >
            <div>
              <p
                style={{
                  fontSize: 11,
                  color: "#4a5568",
                  letterSpacing: "0.12em",
                  textTransform: "uppercase",
                  marginBottom: 6,
                  fontFamily: "'IBM Plex Mono', monospace",
                }}
              >
                Residential Operating Platform
              </p>
              <h1
                style={{
                  fontSize: 22,
                  fontWeight: 700,
                  color: "#f7fafc",
                  letterSpacing: "-0.02em",
                }}
              >
                Renewal Risk Dashboard
              </h1>
            </div>
            <button className="calc-btn" onClick={calculate} disabled={loading}>
              {loading ? (
                <span className="spinner" />
              ) : (
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M14 8A6 6 0 1 1 8 2"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                  <path
                    d="M8 0l2 2-2 2"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
              {loading
                ? "Calculating…"
                : data
                  ? "Recalculate"
                  : "Calculate Risk Scores"}
            </button>
          </div>

          {/* ── Error ── */}
          {error && (
            <div
              style={{
                padding: "12px 16px",
                background: "rgba(229,62,62,0.1)",
                border: "1px solid rgba(229,62,62,0.3)",
                borderRadius: 6,
                color: "#fc8181",
                fontSize: 13,
                marginBottom: 24,
                display: "flex",
                alignItems: "center",
                gap: 10,
              }}
            >
              <span>⚠</span>
              <span>
                <strong>Error:</strong> {error}
              </span>
            </div>
          )}

          {/* ── Empty state ── */}
          {!loading && !error && !data && (
            <div
              style={{
                textAlign: "center",
                padding: "72px 24px",
                border: "1px dashed rgba(255,255,255,0.1)",
                borderRadius: 8,
                color: "#4a5568",
              }}
            >
              <div style={{ fontSize: 32, marginBottom: 12 }}>◎</div>
              <div
                style={{
                  fontSize: 14,
                  fontWeight: 600,
                  color: "#718096",
                  marginBottom: 6,
                }}
              >
                No data yet
              </div>
              <div style={{ fontSize: 12 }}>
                Click "Calculate Risk Scores" to run the analysis for this
                property.
              </div>
            </div>
          )}

          {/* ── Results ── */}
          {data && (
            <>
              {/* Stat cards */}
              <div
                style={{
                  display: "flex",
                  gap: 12,
                  flexWrap: "wrap",
                  marginBottom: 24,
                }}
              >
                <StatCard
                  value={data.totalResidents}
                  label="Residents scored"
                />
                <StatCard
                  value={data.riskTiers.high}
                  label="High risk"
                  color={TIER_CONFIG.high.color}
                />
                <StatCard
                  value={data.riskTiers.medium}
                  label="Medium risk"
                  color={TIER_CONFIG.medium.color}
                />
                <StatCard
                  value={data.riskTiers.low}
                  label="Low risk"
                  color={TIER_CONFIG.low.color}
                />
                <div
                  style={{
                    flex: 1,
                    display: "flex",
                    alignItems: "flex-end",
                    justifyContent: "flex-end",
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      color: "#4a5568",
                      fontFamily: "'IBM Plex Mono', monospace",
                      textAlign: "right",
                    }}
                  >
                    Last calculated
                    <br />
                    <span style={{ color: "#718096" }}>
                      {new Date(data.calculatedAt).toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Tier filters */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  marginBottom: 16,
                  flexWrap: "wrap",
                }}
              >
                <span
                  style={{
                    fontSize: 11,
                    color: "#4a5568",
                    letterSpacing: "0.08em",
                    textTransform: "uppercase",
                    marginRight: 4,
                  }}
                >
                  Filter
                </span>
                {(["all", "high", "medium", "low"] as const).map((t) => (
                  <button
                    key={t}
                    className={`filter-btn${tierFilter === t ? ` filter-btn-active-${t}` : ""}`}
                    onClick={() => setTierFilter(t)}
                  >
                    {t === "all" ? "ALL" : TIER_CONFIG[t].label}
                    {t !== "all" && (
                      <span style={{ marginLeft: 5, opacity: 0.7 }}>
                        ({data.riskTiers[t]})
                      </span>
                    )}
                  </button>
                ))}
                <span
                  style={{ marginLeft: "auto", fontSize: 12, color: "#4a5568" }}
                >
                  {displayedResidents.length} resident
                  {displayedResidents.length !== 1 ? "s" : ""}
                </span>
              </div>

              {/* Table */}
              <div
                style={{
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 8,
                  overflow: "hidden",
                  background: "rgba(255,255,255,0.015)",
                }}
              >
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ background: "rgba(0,0,0,0.25)" }}>
                      <th style={thBase} />
                      <th style={thSortable} onClick={() => toggleSort("name")}>
                        Resident <SortIcon field="name" />
                      </th>
                      <th style={thBase}>Unit</th>
                      <th
                        style={thSortable}
                        onClick={() => toggleSort("daysToExpiry")}
                      >
                        Days to Expiry <SortIcon field="daysToExpiry" />
                      </th>
                      <th
                        style={thSortable}
                        onClick={() => toggleSort("riskScore")}
                      >
                        Risk Score <SortIcon field="riskScore" />
                      </th>
                      <th style={thBase}>Tier</th>
                      <th style={thBase}>Active Signals</th>
                      <th style={thBase}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedResidents.length === 0 && (
                      <tr>
                        <td
                          colSpan={8}
                          style={{
                            ...td,
                            textAlign: "center",
                            color: "#4a5568",
                            padding: "32px 0",
                          }}
                        >
                          No residents match this filter.
                        </td>
                      </tr>
                    )}

                    {displayedResidents.map((r) => {
                      const isExpanded = expandedId === r.residentId;
                      const activeSignalCount = [
                        r.signals.daysToExpiryDays <= 90,
                        r.signals.paymentHistoryDelinquent,
                        r.signals.noRenewalOfferYet,
                        r.signals.rentGrowthAboveMarket,
                      ].filter(Boolean).length;

                      return (
                        <>
                          <tr
                            key={r.residentId}
                            className={`risk-row${isExpanded ? " risk-row-expanded" : ""}`}
                            style={{
                              cursor: "pointer",
                              transition: "background 0.1s",
                            }}
                            onClick={() =>
                              setExpandedId(isExpanded ? null : r.residentId)
                            }
                          >
                            {/* Expand toggle */}
                            <td
                              style={{
                                ...td,
                                width: 36,
                                paddingRight: 0,
                                color: "#4a5568",
                                fontSize: 11,
                              }}
                            >
                              {isExpanded ? "▾" : "▸"}
                            </td>

                            {/* Name */}
                            <td
                              style={{
                                ...td,
                                fontWeight: 600,
                                color: "#f7fafc",
                              }}
                            >
                              {r.name}
                            </td>

                            {/* Unit */}
                            <td
                              style={{
                                ...td,
                                fontFamily: "'IBM Plex Mono', monospace",
                                fontSize: 12,
                                color: "#a0aec0",
                              }}
                            >
                              {r.unitId.slice(-6).toUpperCase()}
                            </td>

                            {/* Days to expiry */}
                            <td style={td}>
                              <span
                                style={{
                                  fontFamily: "'IBM Plex Mono', monospace",
                                  fontSize: 13,
                                  fontWeight: r.daysToExpiry <= 90 ? 600 : 400,
                                  color:
                                    r.daysToExpiry <= 30
                                      ? "#fc8181"
                                      : r.daysToExpiry <= 90
                                        ? "#f6ad55"
                                        : "#a0aec0",
                                }}
                              >
                                {r.daysToExpiry}d
                              </span>
                            </td>

                            {/* Score bar */}
                            <td style={td}>
                              <ScoreBar score={r.riskScore} tier={r.riskTier} />
                            </td>

                            {/* Tier badge */}
                            <td style={td}>
                              <TierBadge tier={r.riskTier} />
                            </td>

                            {/* Active signal dots */}
                            <td style={td}>
                              {activeSignalCount > 0 ? (
                                <div
                                  style={{
                                    display: "flex",
                                    gap: 4,
                                    alignItems: "center",
                                  }}
                                >
                                  {Array.from({
                                    length: activeSignalCount,
                                  }).map((_, i) => (
                                    <span
                                      key={i}
                                      style={{
                                        width: 7,
                                        height: 7,
                                        borderRadius: "50%",
                                        background:
                                          TIER_CONFIG[r.riskTier].color,
                                        opacity: 1 - i * 0.2,
                                      }}
                                    />
                                  ))}
                                </div>
                              ) : (
                                <span
                                  style={{ color: "#4a5568", fontSize: 11 }}
                                >
                                  none
                                </span>
                              )}
                            </td>

                            {/* Trigger renewal button */}
                            <td style={{ ...td, whiteSpace: "nowrap" }}>
                              {(() => {
                                const ts =
                                  triggerStates[r.residentId] || "idle";
                                if (ts === "success")
                                  return (
                                    <span
                                      style={{
                                        fontSize: 12,
                                        color: "#68d391",
                                        fontWeight: 600,
                                      }}
                                    >
                                      ✓ Sent
                                    </span>
                                  );
                                if (ts === "error")
                                  return (
                                    <span
                                      style={{
                                        fontSize: 12,
                                        color: "#fc8181",
                                        fontWeight: 600,
                                      }}
                                    >
                                      ✗ Failed
                                    </span>
                                  );
                                return (
                                  <button
                                    onClick={(e) =>
                                      triggerRenewal(e, r.residentId)
                                    }
                                    disabled={ts === "loading"}
                                    style={{
                                      padding: "4px 10px",
                                      background: "transparent",
                                      border:
                                        "1px solid rgba(255,255,255,0.15)",
                                      borderRadius: 4,
                                      color: "#a0aec0",
                                      fontFamily: "'IBM Plex Sans', sans-serif",
                                      fontSize: 11,
                                      fontWeight: 600,
                                      cursor:
                                        ts === "loading"
                                          ? "not-allowed"
                                          : "pointer",
                                      opacity: ts === "loading" ? 0.5 : 1,
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 5,
                                      transition:
                                        "border-color 0.15s, color 0.15s",
                                    }}
                                    onMouseEnter={(e) => {
                                      if (ts !== "loading") {
                                        (
                                          e.currentTarget as HTMLElement
                                        ).style.borderColor =
                                          "rgba(99,179,237,0.5)";
                                        (
                                          e.currentTarget as HTMLElement
                                        ).style.color = "#63b3ed";
                                      }
                                    }}
                                    onMouseLeave={(e) => {
                                      (
                                        e.currentTarget as HTMLElement
                                      ).style.borderColor =
                                        "rgba(255,255,255,0.15)";
                                      (
                                        e.currentTarget as HTMLElement
                                      ).style.color = "#a0aec0";
                                    }}
                                  >
                                    {ts === "loading" ? (
                                      <span
                                        className="spinner"
                                        style={{
                                          width: 10,
                                          height: 10,
                                          borderWidth: 1.5,
                                        }}
                                      />
                                    ) : (
                                      "↗"
                                    )}
                                    {ts === "loading" ? "Sending…" : "Trigger"}
                                  </button>
                                );
                              })()}
                            </td>
                          </tr>

                          {/* Expanded signal breakdown */}
                          {isExpanded && (
                            <tr key={`${r.residentId}-detail`}>
                              <td
                                colSpan={8}
                                style={{
                                  padding: 0,
                                  borderBottom:
                                    "1px solid rgba(255,255,255,0.05)",
                                }}
                              >
                                <div
                                  style={{
                                    padding: "16px 24px 16px 52px",
                                    background: "rgba(99,179,237,0.03)",
                                    borderTop:
                                      "1px solid rgba(99,179,237,0.08)",
                                  }}
                                >
                                  <div
                                    style={{
                                      fontSize: 10,
                                      color: "#4a5568",
                                      letterSpacing: "0.12em",
                                      textTransform: "uppercase",
                                      marginBottom: 12,
                                      fontFamily: "'IBM Plex Mono', monospace",
                                    }}
                                  >
                                    Signal Breakdown
                                  </div>
                                  <div style={{ maxWidth: 500 }}>
                                    <SignalRow
                                      active={r.signals.daysToExpiryDays <= 90}
                                      label="Lease expiry within 90 days"
                                      description={`Expires in ${r.signals.daysToExpiryDays} days — ${r.signals.daysToExpiryDays <= 90 ? "within the high-risk window" : "outside the risk window"}`}
                                    />
                                    <SignalRow
                                      active={
                                        r.signals.paymentHistoryDelinquent
                                      }
                                      label="Payment delinquency"
                                      description={
                                        r.signals.paymentHistoryDelinquent
                                          ? "Late fee recorded in the past 6 months"
                                          : "No late fees in the past 6 months"
                                      }
                                    />
                                    <SignalRow
                                      active={r.signals.noRenewalOfferYet}
                                      label="No renewal offer on file"
                                      description={
                                        r.signals.noRenewalOfferYet
                                          ? "No renewal offer sent — no retention strategy in place"
                                          : "A renewal offer exists for this resident"
                                      }
                                    />
                                    <SignalRow
                                      active={r.signals.rentGrowthAboveMarket}
                                      label="Market rent 10%+ above current rent"
                                      description={
                                        r.signals.rentGrowthAboveMarket
                                          ? "Significant rent increase expected at renewal — flight risk"
                                          : "Rent gap is below the 10% threshold"
                                      }
                                    />
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}

export default RenewalRiskPage;
