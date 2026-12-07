import { notFound } from "next/navigation";
import { beginnerPages } from "../../beginner-pages";
import { BeginnerWorkspace } from "../../beginner-workspace";

export function generateStaticParams() {
  return beginnerPages.filter(page => page.id !== "home").map(page => ({ view: page.id }));
}

export default async function Page({ params }: { params: Promise<{ view: string }> }) {
  const { view } = await params;
  const page = beginnerPages.find(candidate => candidate.id === view && candidate.id !== "home");
  if (!page) notFound();
  return <BeginnerWorkspace view={page.id} />;
}
