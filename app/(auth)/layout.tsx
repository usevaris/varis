import Link from "next/link";
import Image from "next/image";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-6 py-12">
      <Link href="/" className="mb-10">
        <Image
          className="h-6 w-auto dark:invert"
          src="/varis_logo.svg"
          alt="Varis"
          width={100}
          height={32}
          priority
        />
      </Link>
      {children}
    </div>
  );
}
