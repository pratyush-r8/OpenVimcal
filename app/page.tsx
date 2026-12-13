import { redirect } from "next/navigation";

// The app lives at /slots (owner, password-protected) and /meet/<id> (guests).
export default function Home() {
  redirect("/slots");
}
