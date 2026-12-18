"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";
import { NAV } from "@/lib/nav";


export default function NavLinks() {
  const path = usePathname();
  return NAV.map((n) => {
    const on = path === n.href || (n.href === "/explore" && path.startsWith("/explore"));
    return (
      <Link
        key={n.href}
        href={n.href}
        aria-current={on ? "page" : undefined}
        className={cx(
          "whitespace-nowrap rounded-md px-2.5 py-1.5 transition",
          n.href !== "/explore" && "hidden sm:inline-block",
          on ? "bg-raised text-ink" : "text-ink-3 hover:text-ink",
        )}
      >
        {n.label}
      </Link>
    );
  });
}
