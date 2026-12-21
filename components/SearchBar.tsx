"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "@/components/NavigationLoading";
import { usePathname } from "next/navigation";
import { useNavigationLoading } from "@/components/NavigationLoading";
import { PendingRows } from "@/components/LoadingUI";
import { SearchIcon } from "./Icons";
import { VendorImage } from "./VendorImage";
import GroceryDiscoverySearchBar from "./GroceryDiscoverySearchBar";

type SearchResultItem = {
  id: string;
  name: string;
  brand: string;
  category: string;
  price: string;
  image?: string;
  href?: string;
  bucket: 'exact' | 'similar' | 'associated';
  rank: number;
};

type SearchApiResponse = {
  query: string;
  normalized_query: string;
  exact: SearchResultItem[];
  similar: SearchResultItem[];
  associated: SearchResultItem[];
};

function LegacySearchBar({
  placeholder,
  initialValue = "",
  variant,
  scope,
  size
}: {
  placeholder?: string;
  initialValue?: string;
  variant?: "global" | "grocery";
  scope?: "global" | "grocery";
  size?: "sm" | "md";
}) {
  const [query, setQuery] = useState(initialValue);
  const [results, setResults] = useState<SearchApiResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [focusRevision, setFocusRevision] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const isUserTypingRef = useRef(false);
  const router = useNavigationLoading();
  const pathname = usePathname();

  const isGrocery =
    variant === "grocery" ||
    scope === "grocery" ||
    (variant !== "global" && scope !== "global" && Boolean(pathname?.startsWith("/grocery")));

  const isCompact = size === "sm" || (!size && isGrocery);
  const activePlaceholder =
    placeholder || (isGrocery ? "Search groceries, brands or products…" : "Search laptops, phones...");

  useEffect(() => {
    isUserTypingRef.current = false;
    setQuery(initialValue);
    setResults(null); setSearchFailed(false); setLoading(false);
    setOpen(false);
  }, [initialValue]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      setResults(null); setSearchFailed(false);
      setOpen(false);
      setLoading(false);
      return;
    }

    if (!isUserTypingRef.current) return;

    const controller = new AbortController();

    const fetchResults = async () => {
      if(!isUserTypingRef.current) return;
      setLoading(true); setSearchFailed(false);
      setOpen(true);
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}&type=${isGrocery ? "grocery" : "general"}`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const data: SearchApiResponse = await res.json();
          if (!controller.signal.aborted && isUserTypingRef.current) setResults(data);
        } else if (!controller.signal.aborted) { setResults(null); setSearchFailed(true); }
      } catch (err: unknown) {
        if (err instanceof Error && err.name !== "AbortError") {
          setResults(null); setSearchFailed(true);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    const timer = setTimeout(fetchResults, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, isGrocery, focusRevision]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    setOpen(false);
    isUserTypingRef.current = false;
    if (!trimmed) {
      if (isGrocery) router.push("/grocery");
      return;
    }
    const basePath = isGrocery ? "/grocery" : "/search";
    router.push(`${basePath}?q=${encodeURIComponent(trimmed)}`);
  }

  function handleFocus() {
    const trimmed = query.trim();
    if (trimmed.length === 0) return;
    setOpen(true);
    if (!results || results.query.toLowerCase() !== trimmed.toLowerCase()) {
      isUserTypingRef.current = true;
      setFocusRevision(n=>n+1);
    }
  }

  const getItemHref = (item: SearchResultItem) =>
    item.href || (isGrocery ? `/grocery?q=${encodeURIComponent(item.name)}` : `/product/${encodeURIComponent(item.id)}`);

  const totalCount = (results?.exact?.length || 0) + (results?.similar?.length || 0);

  return (
    <div
      ref={containerRef}
      className={`search ${isCompact ? "search--sm" : ""}`}
      style={{ width: "100%", position: "relative", zIndex: open ? 9999 : "auto" }}
    >
      <form onSubmit={handleSubmit} className="search__bar">
        <SearchIcon size={20} className="faint" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            isUserTypingRef.current = true;
            setResults(null); setSearchFailed(false);
            setQuery(e.target.value);
          }}
          onFocus={handleFocus}
          placeholder={activePlaceholder}
        />
        <button type="submit" className="btn btn--primary">Search</button>
      </form>

      {open && query.trim().length > 0 && (
        <div
          className="search__drop"
          style={{ boxShadow: "0 12px 48px rgba(0,0,0,0.15)", border: "1px solid var(--border)" }}
        >
          {loading && <div className="search__label"><PendingRows label={isGrocery?"Searching groceries":"Searching catalog"}/></div>}

          {!loading && results && results.normalized_query && results.normalized_query.toLowerCase() !== query.trim().toLowerCase() && (
            <div className="search__label" style={{ color: "var(--violet)" }}>
              Showing results for &ldquo;{results.normalized_query}&rdquo;
            </div>
          )}

          {!loading && searchFailed && <div className="search__label" role="alert">Search unavailable. Try again.</div>}
          {!loading && !searchFailed && results && totalCount === 0 && <div className="search__label">No matches found.</div>}

          {results && results.exact.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div className="search__label">Exact Matches</div>
              {results.exact.slice(0, 5).map((item) => (
                <Link
                  key={item.id}
                  href={getItemHref(item)}
                  onClick={() => {
                    isUserTypingRef.current = false;
                    setOpen(false);
                  }}
                  className="search__item"
                >
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 10,
                      background: "var(--canvas)",
                      display: "grid",
                      placeItems: "center",
                      overflow: "hidden",
                      flexShrink: 0
                    }}
                  >
                    {item.image ? (
                      (isGrocery ? <VendorImage src={item.image} alt={item.name} style={{ width: "100%", height: "100%", objectFit: "contain" }} /> : <img src={item.image} alt={item.name} style={{ width: "100%", height: "100%", objectFit: "contain" }} />)
                    ) : (
                      <SearchIcon size={18} className="faint" />
                    )}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <span
                      className="search__title"
                      style={{ color: "#000", display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                    >
                      {item.name}
                    </span>
                    <span className="search__meta" style={{ display: "block" }}>
                      {item.category}{item.price ? ` • ${item.price}` : ""}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}

          {results && results.similar.length > 0 && (
            <div>
              <div className="search__label" style={{ color: "var(--green)" }}>Similar & Alternatives</div>
              {results.similar.slice(0, 3).map((item) => (
                <Link
                  key={item.id}
                  href={getItemHref(item)}
                  onClick={() => {
                    isUserTypingRef.current = false;
                    setOpen(false);
                  }}
                  className="search__item"
                  style={{ padding: "8px 12px" }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <span className="search__title" style={{ color: "#000" }}>{item.name}</span>
                    <span className="search__meta">
                      {item.category}{item.price ? ` • ${item.price}` : ""}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function SearchBar(props: Parameters<typeof LegacySearchBar>[0]) {
  const pathname = usePathname();
  const isGrocery = props.variant === "grocery" || props.scope === "grocery" ||
    (props.variant !== "global" && props.scope !== "global" && Boolean(pathname?.startsWith("/grocery")));
  return isGrocery
    ? <GroceryDiscoverySearchBar placeholder={props.placeholder} initialValue={props.initialValue} size={props.size}/>
    : <LegacySearchBar {...props}/>;
}
