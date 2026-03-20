import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

interface Property {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  zip_code: string;
}

const API_URL = import.meta.env.VITE_API_URL || "";

function App() {
  const [properties, setProperties] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API_URL}/api/v1/properties`)
      .then((res) => {
        if (!res.ok) throw new Error("Failed to fetch properties");
        return res.json();
      })
      .then((data) => {
        setProperties(data);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, []);

  return (
    <div className="min-h-screen" style={{ background: "#0d1117" }}>
      <div className="max-w-2xl mx-auto p-8">
        {/* Header */}
        <div className="mb-10">
          <p
            style={{
              fontSize: 11,
              color: "#4a5568",
              letterSpacing: "0.12em",
              textTransform: "uppercase",
              marginBottom: 8,
              fontFamily: "'IBM Plex Mono', monospace",
            }}
          >
            Residential Operating Platform
          </p>
          <h1
            style={{
              fontSize: 24,
              fontWeight: 700,
              color: "#f7fafc",
              letterSpacing: "-0.02em",
            }}
          >
            Properties
          </h1>
          <p style={{ fontSize: 13, color: "#718096", marginTop: 6 }}>
            Select a property to view its renewal risk dashboard.
          </p>
        </div>

        {/* States */}
        {loading && (
          <p
            style={{
              fontSize: 13,
              color: "#4a5568",
              fontFamily: "'IBM Plex Mono', monospace",
            }}
          >
            Loading…
          </p>
        )}
        {error && (
          <div
            style={{
              padding: "12px 16px",
              background: "rgba(229,62,62,0.1)",
              border: "1px solid rgba(229,62,62,0.3)",
              borderRadius: 6,
              color: "#fc8181",
              fontSize: 13,
            }}
          >
            ⚠ {error}
          </div>
        )}

        {/* Property list */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {properties.map((p) => (
            <Link
              key={p.id}
              to={`/properties/${p.id}/renewal-risk`}
              style={{
                display: "block",
                padding: "16px 20px",
                background: "rgba(255,255,255,0.03)",
                border: "1px solid rgba(255,255,255,0.08)",
                borderRadius: 6,
                textDecoration: "none",
                transition: "border-color 0.15s, background 0.15s",
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.borderColor =
                  "rgba(99,179,237,0.4)";
                (e.currentTarget as HTMLElement).style.background =
                  "rgba(99,179,237,0.05)";
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.borderColor =
                  "rgba(255,255,255,0.08)";
                (e.currentTarget as HTMLElement).style.background =
                  "rgba(255,255,255,0.03)";
              }}
            >
              <div
                style={{
                  fontWeight: 600,
                  color: "#f7fafc",
                  fontSize: 14,
                  marginBottom: 4,
                }}
              >
                {p.name}
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: "#718096",
                  fontFamily: "'IBM Plex Mono', monospace",
                }}
              >
                {p.address}, {p.city}, {p.state} {p.zip_code}
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

export default App;
