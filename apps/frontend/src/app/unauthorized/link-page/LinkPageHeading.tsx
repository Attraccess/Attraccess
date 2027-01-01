/** The heading of a page behind an email link, in the size of the other pages before sign-in. */
export function LinkPageHeading({ children }: Readonly<{ children: string }>) {
  return <h1 className="text-3xl font-bold">{children}</h1>;
}
