import type { Metadata } from "next";
import { Libre_Baskerville, Manrope } from "next/font/google";
import "./globals.css";
import { SiteChrome } from "@/components/site-chrome";
import { organization } from "@/lib/site-data";

const displayFont = Libre_Baskerville({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["400", "700"],
});

const bodyFont = Manrope({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const siteUrl = organization.domain.replace(/\/+$/, "");
const googleSiteVerification = process.env.GOOGLE_SITE_VERIFICATION?.trim();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Equity Bridge Foundation",
    template: "%s | Equity Bridge Foundation",
  },
  description:
    "Equity Bridge Foundation works to close the access-to-justice gap for women and underprivileged communities in Ghana through legal aid, advocacy, and public legal education.",
  keywords: [
    "Equity Bridge Foundation",
    "Ghana legal aid",
    "access to justice",
    "human rights advocacy",
    "women's rights",
  ],
  openGraph: {
    title: "Equity Bridge Foundation",
    description:
      "Bridging the Gap Between Rights and Justice.",
    url: siteUrl,
    siteName: "Equity Bridge Foundation",
    type: "website",
    locale: "en_GH",
  },
  twitter: {
    card: "summary_large_image",
    title: "Equity Bridge Foundation",
    description: "Bridging the Gap Between Rights and Justice.",
  },
  ...(googleSiteVerification
    ? { verification: { google: googleSiteVerification } }
    : {}),
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${displayFont.variable} ${bodyFont.variable} h-full antialiased`}>
      <body className="site-shell">
        <SiteChrome>{children}</SiteChrome>
      </body>
    </html>
  );
}
