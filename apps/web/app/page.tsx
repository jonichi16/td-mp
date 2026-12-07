import { SessionView } from "./session-view";

export default function Home() {
  return (
    <main className="mx-auto max-w-2xl space-y-3 p-8">
      <h1 className="font-semibold text-3xl">Tandaan</h1>
      <SessionView />
    </main>
  );
}
