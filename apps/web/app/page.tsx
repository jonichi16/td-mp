import { SessionView } from "./session-view";

export default function Home() {
  return (
    <main className="mx-auto max-w-2xl space-y-3 p-4 sm:p-8 lg:has-[[data-layout=tracking]]:max-w-5xl">
      <h1 className="font-semibold text-3xl">Tandaan</h1>
      <SessionView />
    </main>
  );
}
