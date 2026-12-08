import { NextRequest, NextResponse } from "next/server";

/**
 * TV devices have no precise pointer — the desktop UI is mouse/touch-first and
 * unreadable at 3 m, so any television-class user agent is sent to /tv, the
 * remote-first interface. Matches real TV stacks (Android TV / Fire TV / Google
 * TV, Apple TV, Chromecast, Samsung Tizen, LG webOS, PlayStation, Xbox) while
 * leaving ordinary Android phones untouched ("Android" without "TV"/"AFT").
 */
const TV_UA =
  /AppleTV|Apple\s?TV|Android\s?TV|AFT\w?\(|AFTM|Bravia|CrKey|GoogleTV|Fire\s?TV|NETCAST|PlayStation|PS5|PS4|SmartTV|SMART-TV|SONY-DTV|Tizen|Web0S|webOS\.TV|WebOS\s?TV[^;]*|Xbox|Viera|HbbTV/i;

export function middleware(req: NextRequest) {
  const ua = req.headers.get("user-agent") ?? "";
  if (TV_UA.test(ua) && req.nextUrl.pathname === "/") {
    return NextResponse.redirect(new URL("/tv", req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/"],
};
