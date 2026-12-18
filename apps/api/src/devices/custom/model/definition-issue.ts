export interface DefinitionIssue {
  path: (string | number)[];
  message: string;
  /** The message in German, when whoever found it knows it. The web app translates the others. */
  messageDe?: string;
}
