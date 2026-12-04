import type { Metadata } from "next";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import LogoutButton from "@/components/LogoutButton";
import { hasValidCookie, isAuthRequired } from "@/lib/auth";
import "./layout.css";

export const metadata: Metadata = {
  title: "NextChat",
  description: "simple chat app",
  applicationName: "NextChat",
  appleWebApp: {
    capable: true,
    title: "NextChat",
    statusBarStyle: "default",
  },
  icons: {
    icon: [{ url: "/pwa-icons/192", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/pwa-icons/180", sizes: "180x180", type: "image/png" }],
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const isLoggedIn = await hasValidCookie();
  const showLogout = isAuthRequired() && isLoggedIn;

  return (
    <html lang="en">
      <body suppressHydrationWarning>
        <ServiceWorkerRegister />
        <nav className="navbar">
          <div className="nav-container">
            <h1 className="logo">Next Phone Call</h1>
            <ul className="nav-links">
              <li
                id="connection-status-slot"
                className="connection-status-slot"
              />
              <li id="profile-menu-slot" className="profile-menu-slot" />
              <li className="nav-logout">{showLogout && <LogoutButton />}</li>
            </ul>
          </div>
        </nav>

        <main className="main-content">{children}</main>
      </body>
    </html>
  );
}
