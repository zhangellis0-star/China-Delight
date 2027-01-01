"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import type { PlaceSuggestion } from "@/lib/delivery-places";
import type { DeliveryAddress } from "@/lib/uber-direct";

type Props = {
  value: string;
  inputRef: React.RefObject<HTMLInputElement>;
  onChange: (value: string) => void;
  onSelect: (address: DeliveryAddress) => void;
};

export function AddressAutocomplete({ value, inputRef, onChange, onSelect }: Props) {
  const id = useId();
  const listId = `${id}-suggestions`;
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [highlight, setHighlight] = useState(-1);
  const [message, setMessage] = useState("");
  const [resolving, setResolving] = useState(false);
  const session = useRef<string | null>(null);
  const searchRequest = useRef<AbortController | null>(null);
  const detailRequest = useRef<AbortController | null>(null);
  const open = focused && suggestions.length > 0;
  useEffect(() => () => { searchRequest.current?.abort(); detailRequest.current?.abort(); }, []);

  useEffect(() => {
    if (!focused || query.trim().length < 3) return;
    const controller = new AbortController();
    searchRequest.current = controller;
    const timer = window.setTimeout(async () => {
      try {
        session.current ??= crypto.randomUUID();
        const response = await fetch("/api/delivery/places", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "suggest", query, sessionToken: session.current }),
          signal: controller.signal
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setMessage(data.error || "Suggestions unavailable. Enter your address manually.");
          return;
        }
        setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
        setHighlight(-1);
        setMessage(data.suggestions?.length ? "" : "No suggestions. Enter your address manually.");
      } catch {
        if (!controller.signal.aborted) setMessage("Suggestions unavailable. Enter your address manually.");
      }
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, focused]);

  async function choose(suggestion: PlaceSuggestion) {
    const token = session.current;
    if (!token) return;
    searchRequest.current?.abort();
    detailRequest.current?.abort();
    const controller = new AbortController();
    detailRequest.current = controller;
    session.current = null;
    setSuggestions([]);
    setQuery("");
    setHighlight(-1);
    setResolving(true);
    setMessage("Filling address...");
    try {
      const response = await fetch("/api/delivery/places", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resolve", placeId: suggestion.id, sessionToken: token }),
        signal: controller.signal
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok || !data.address) {
        setMessage(data.error || "Please enter the full address manually.");
        return;
      }
      onSelect(data.address);
      setMessage("");
    } catch {
      if (!controller.signal.aborted) setMessage("Could not fill address. Enter it manually.");
    } finally {
      if (detailRequest.current === controller) setResolving(false);
    }
  }

  return (
    <div className="relative grid gap-1">
      <label htmlFor={id} className="font-bold">Street address</label>
      <input
        id={id} ref={inputRef} required autoComplete="off" maxLength={150}
        role="combobox" aria-autocomplete="list" aria-expanded={open}
        aria-controls={open ? listId : undefined} aria-activedescendant={open && highlight >= 0 ? `${listId}-${highlight}` : undefined}
        value={value} placeholder="Start typing your street address"
        className="focus-ring h-12 w-full min-w-0 rounded-md border border-stone-300 bg-white px-3"
        onFocus={() => setFocused(true)}
        onBlur={() => { searchRequest.current?.abort(); setFocused(false); setSuggestions([]); setHighlight(-1); setQuery(""); session.current = null; }}
        onChange={(event) => {
          searchRequest.current?.abort();
          detailRequest.current?.abort();
          detailRequest.current = null;
          setResolving(false);
          setSuggestions([]);
          setHighlight(-1);
          setMessage("");
          setQuery(event.target.value);
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) { event.preventDefault(); setSuggestions([]); setQuery(""); }
          else if (event.key === "ArrowDown" && open) { event.preventDefault(); setHighlight((n) => (n + 1) % suggestions.length); }
          else if (event.key === "ArrowUp" && open) { event.preventDefault(); setHighlight((n) => n <= 0 ? suggestions.length - 1 : n - 1); }
          else if (event.key === "Enter" && open) {
            event.preventDefault();
            if (highlight >= 0) void choose(suggestions[highlight]);
          }
        }}
      />
      {open && (
        <div className="absolute inset-x-0 top-[76px] z-30 overflow-hidden rounded-md border border-stone-300 bg-white shadow-lg">
          <ul id={listId} role="listbox" aria-label="Suggested addresses">
            {suggestions.map((suggestion, index) => (
              <li key={suggestion.id} id={`${listId}-${index}`} role="option" aria-selected={index === highlight}
                className={`flex cursor-pointer items-start gap-2 border-b border-stone-100 px-3 py-3 text-sm ${index === highlight ? "bg-red-50" : "hover:bg-stone-50"}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void choose(suggestion)}>
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-stone-500" aria-hidden="true" />
                <span className="break-words">{suggestion.text}</span>
              </li>
            ))}
          </ul>
          <p className="px-3 py-2 text-right text-xs font-semibold text-stone-600" translate="no">Google Maps</p>
        </div>
      )}
      {message && <p className="text-xs text-stone-600" role="status">{message}</p>}
      {!resolving && !message && <p className="text-xs text-stone-600">Choose a suggestion or enter your address manually.</p>}
    </div>
  );
}
