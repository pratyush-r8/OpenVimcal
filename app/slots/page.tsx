import type { Metadata } from "next";
import Picker from "./Picker";
import { DEFAULT_TITLE } from "../../lib/slots/config";
import { PUBLIC_DEMO } from "../../components/DemoBanner";

export const metadata: Metadata = { title: "OpenVimcal", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default function SlotsPage() {
  return <Picker googleReady={!!process.env.GOOGLE_CLIENT_ID || process.env.SLOTS_DEMO === "1"} defaultTitle={DEFAULT_TITLE} demo={PUBLIC_DEMO} />;
}
