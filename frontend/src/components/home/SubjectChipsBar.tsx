import Link from "next/link";
import { cacheLife, cacheTag } from "next/cache";
import { CatalogService, type Category } from "@/gen/catalog/v1/catalog_pb";
import { getPublicRpcServerClient } from "@/lib/server_connect_client";

async function getPublicSubjects(): Promise<Category[]> {
  "use cache";
  cacheTag("categories", "catalog", "landing-subjects");

  try {
    const client = getPublicRpcServerClient(CatalogService);
    const response = await client.listCategories({ type: "SUBJECT" });
    cacheLife("hours");
    return response.categories.slice(0, 8);
  } catch {
    cacheLife({ stale: 5, revalidate: 5, expire: 10 });
    return [];
  }
}

export async function SubjectChipsBar() {
  const subjects = await getPublicSubjects();

  if (subjects.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-2 pt-2">
      <span className="text-xs font-medium text-on-surface-variant mr-1">Lĩnh vực hiện có:</span>
      {subjects.map((subject) => {
        const queryValue = subject.slug || subject.name;
        return (
          <Link
            key={subject.id}
            href={`/courses?subject=${encodeURIComponent(queryValue)}`}
            prefetch="prefetch"
            className="inline-flex items-center px-3 py-1.5 rounded-full text-xs font-medium bg-surface-container-low border border-outline-variant text-on-surface-variant hover:text-primary hover:border-primary/50 hover:bg-surface-container transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            {subject.name}
          </Link>
        );
      })}
    </div>
  );
}
