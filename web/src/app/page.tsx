import { CompareWorkbench } from "@/components/CompareWorkbench";

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#111214]">
      <CompareWorkbench />

      <footer className="px-4 py-2 border-t border-zinc-800/80 bg-zinc-950 text-[11px] text-zinc-500 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <span>
          Metric:{" "}
          <a
            href="https://github.com/gfxdisp/FovVideoVDP"
            target="_blank"
            rel="noreferrer"
            className="text-zinc-400 hover:text-zinc-200 underline underline-offset-2"
          >
            FovVideoVDP
          </a>{" "}
          (CC BY-NC 4.0, non-commercial)
        </span>
        <span>Mantiuk et al., ACM TOG (SIGGRAPH 2021)</span>
      </footer>
    </div>
  );
}
