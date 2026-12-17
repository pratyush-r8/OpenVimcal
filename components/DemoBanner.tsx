// Shown only on the hosted demo (SLOTS_DEMO=1 and SLOTS_PUBLIC_DEMO=1).
export const PUBLIC_DEMO = process.env.SLOTS_DEMO === "1" && process.env.SLOTS_PUBLIC_DEMO === "1";
const REPO = "https://github.com/pratyush-r8/OpenVimcal";

export default function DemoBanner() {
  return (
    <div
      style={{
        background: "#0d7c66",
        color: "#fff",
        font: '13px/1.4 -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif',
        padding: "7px 16px",
        textAlign: "center",
        flex: "none",
      }}
    >
      Live demo with a fake calendar. Nothing is sent to anyone, so use made-up names and emails.{" "}
      <a href={REPO} style={{ color: "#fff", fontWeight: 600 }}>
        Get your own on GitHub
      </a>
    </div>
  );
}
