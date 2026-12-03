// The design system connector contract (PRD omni-loop-38). A design system declares itself in its
// own package.json under `omni.design`; the repository's config holds the same fields, plus the
// package they came from and the `fleet` flag, under `design.system`. Omni never names one design
// system: it reads what is declared, and refuses what does not read, naming the field.
import { z } from 'zod';

const text = z.string().min(1);

/** What a design system's package declares: how to wire a repository, check it and reach its tools. */
const declarationShape = {
  name: text,
  setup: text,
  check: text,
  mcp: text,
  manifest: text,
};

const FLEET_MODES = ['allow', 'off'] as const;

/** The `omni.design` field of a design system's package.json. */
const declarationSchema = z.object(declarationShape);

/** The `design.system` block of the config: the declaration, its package and the fleet flag. */
export const designSystemSchema = z
  .object({
    ...declarationShape,
    package: text,
    fleet: z.enum(FLEET_MODES, { error: (issue) => `${String(issue.input)} is no fleet mode — one of ${FLEET_MODES.join(', ')}` }).default('off'),
  })
  .strict();

export type Declaration = z.infer<typeof declarationSchema>;

export type DeclarationRead = { readonly kind: 'read'; readonly declaration: Declaration } | { readonly kind: 'refused'; readonly refusals: readonly string[] };

/** Each refusal names its field: `omni.design.setup: …`. */
function refusalsOf(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${['omni', 'design', ...issue.path.map(String)].join('.')}: ${issue.message}`);
}

/** Reads a package.json's `omni.design` value. A value that is no object is refused as the whole field. */
export function parseDeclaration(value: unknown): DeclarationRead {
  const result = declarationSchema.safeParse(value);
  if (result.success) return { kind: 'read', declaration: result.data };
  return { kind: 'refused', refusals: refusalsOf(result.error) };
}

/** Reads a parsed package.json: its `omni.design` field, or a refusal saying it declares none. */
export function readPackageDeclaration(packageJson: unknown): DeclarationRead {
  const omni = typeof packageJson === 'object' && packageJson !== null && 'omni' in packageJson ? packageJson.omni : undefined;
  const design = typeof omni === 'object' && omni !== null && 'design' in omni ? omni.design : undefined;
  if (design === undefined) return { kind: 'refused', refusals: ['omni.design: the package declares no design system'] };
  return parseDeclaration(design);
}
