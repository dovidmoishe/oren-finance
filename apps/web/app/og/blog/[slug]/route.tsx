import { posts } from "@/app/blog/posts";
import { publishedOn } from "@/app/blog/post-layout";
import { renderArticleCard } from "@/lib/article-og";
import { formatDate } from "@/components/ui/utils";

// Drawn once per post at build time. Any other slug is a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return posts.map((post) => ({ slug: post.slug }));
}

export async function GET(_request: Request, { params }: RouteContext<"/og/blog/[slug]">) {
  const { slug } = await params;
  const post = posts.find((item) => item.slug === slug);
  if (!post) return new Response("Not found", { status: 404 });
  return renderArticleCard({ kind: "Blog", title: post.title, date: formatDate(publishedOn(post), "en-US", "UTC", "", { month: "long" }), slug });
}
