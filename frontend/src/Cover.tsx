import { useState } from "react";
import type { Title } from "./api";
export function Cover({ title }: { title: Title }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="cover">
      {title.cover_url && !failed ? (
        <img
          src={title.cover_url}
          alt={`Cover of ${title.title}`}
          onError={() => setFailed(true)}
          loading="lazy"
        />
      ) : (
        <div className="booktype">
          <span>OBSESSIA / {title.kind}</span>
          <strong>{title.title}</strong>
          <span>Cover unavailable</span>
        </div>
      )}
    </div>
  );
}
