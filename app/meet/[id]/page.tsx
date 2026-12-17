import type { Metadata } from "next";
import Booker from "./Booker";
import { OWNER_NAME as OWNER } from "../../../lib/slots/config";
import DemoBanner, { PUBLIC_DEMO } from "../../../components/DemoBanner";

export const metadata: Metadata = {
  title: `Book a time with ${OWNER}`,
  robots: { index: false, follow: false },
};

export default function MeetPage({ params }: { params: { id: string } }) {
  return (
    <>
      {PUBLIC_DEMO && <DemoBanner />}
      <Booker id={params.id} ownerName={OWNER} />
    </>
  );
}
