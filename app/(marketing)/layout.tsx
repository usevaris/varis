export default function RootLayout({ children }: LayoutProps<"/">) {
  return <div className="h-screen flex flex-col">{children}</div>;
}

function NavBar() {
  return <nav className="w-full flex">
    
  </nav>;
}
