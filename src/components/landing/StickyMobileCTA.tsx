"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, PlayCircle } from "lucide-react";

export function StickyMobileCTA() {
  const [visible, setVisible] = useState(false);
  const [registerUrl, setRegisterUrl] = useState("/register");

  useEffect(() => {
    if (typeof window !== "undefined") {
      if (window.location.search) {
        setRegisterUrl(`/register${window.location.search}`);
      }

      const handleScroll = () => {
        setVisible(window.scrollY > 420);
      };

      handleScroll();
      window.addEventListener("scroll", handleScroll, { passive: true });
      return () => window.removeEventListener("scroll", handleScroll);
    }
  }, []);

  if (!visible) return null;

  return (
    <div className="sm:hidden fixed bottom-0 left-0 right-0 z-40 p-3 bg-card/95 backdrop-blur-md border-t border-border shadow-xl">
      <Link
        href={registerUrl}
        className="w-full min-h-[44px] flex items-center justify-between px-5 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 active:from-indigo-700 active:to-violet-700 text-white font-bold text-sm shadow-md"
      >
        <span className="flex items-center gap-2">
          <PlayCircle className="w-4 h-4 shrink-0" />
          <span>Start free</span>
        </span>
        <span className="flex items-center gap-1 text-xs font-semibold">
          <span>1 free interview</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
        </span>
      </Link>
    </div>
  );
}
