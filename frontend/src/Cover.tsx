import { useState } from "react";
import type { Title } from "./api";
export function Cover({ title }: { title: Title }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  return (
    <div className="cover">
      {title.cover_url && title.cover_url !== failedSource ? (
        <img
          key={title.cover_url}
          src={title.cover_url}
          alt={`Cover of ${title.title}`}
          onError={() => setFailedSource(title.cover_url)}
          loading="lazy"
          decoding="async"
        />
      ) : (
        <div
          className="cover-placeholder"
          role="img"
          aria-label={`Cover unavailable for ${title.title}`}
        >
          <span aria-hidden="true">▤</span>
          <span>Cover unavailable</span>
        </div>
      )}
    </div>
  );
}
