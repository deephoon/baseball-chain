"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";
import { NAV } from "@/lib/nav";

export default function NavLinks() {
  const path = usePathname();
  return NAV.map((n) => {
    const on =
      path === n.href ||
      (n.href === "/explore" && path.startsWith("/explore")) ||
      (n.href === "/analyze" && path.startsWith("/analyze"));
    const primaryMobile = n.href === "/explore" || n.href === "/analyze" || n.href === "/report";
    return (
      <Link
        key={n.href}
        href={n.href}
        aria-current={on ? "page" : undefined}
        className={cx(
          "min-h-10 items-center whitespace-nowrap rounded-lg px-3 font-medium transition-[background-color,color] duration-150 ease-out sm:min-h-8 sm:px-2.5",
          primaryMobile ? "inline-flex" : "hidden md:inline-flex",
          on
            ? "bg-raised text-ink ring-1 ring-inset ring-line-strong"
            : "text-ink-3 hover:bg-raised/60 hover:text-ink",
        )}
      >
        {n.label}
      </Link>
    );
  });
}
