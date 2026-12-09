import { cacheLife, cacheTag } from "next/cache";
import { CatalogService, type Category } from "@/gen/catalog/v1/catalog_pb";
import { getPublicRpcServerClient } from "@/lib/server_connect_client";
import { SubjectChipLink } from "./SubjectChipLink";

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
        return <SubjectChipLink key={subject.id} queryValue={queryValue} label={subject.name} />;
      })}
    </div>
  );
}
