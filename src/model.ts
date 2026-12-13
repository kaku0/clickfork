import { z } from "zod";

export const settingsSchema = z
  .object({
    depth: z.number().int().min(1).max(5),
    limit: z.number().int().min(1).max(100),
    settle: z.number().int().min(50).max(5000),
    timeout: z.number().int().min(300).max(60_000),
    width: z.number().int().min(320).max(2400),
    height: z.number().int().min(320).max(1800),
    scope: z.string().min(1).max(500).optional(),
    ignore: z.string().min(1).max(500).optional(),
    steps: z.array(z.string().trim().min(1).max(220)).min(1).max(5).optional(),
    screenshots: z.boolean(),
  })
  .refine((value) => value.settle < value.timeout, "Settle time must be less than the timeout.");

export type Settings = z.infer<typeof settingsSchema>;

export const defaults: Settings = {
  depth: 3,
  limit: 18,
  settle: 180,
  timeout: 4500,
  width: 1180,
  height: 800,
  screenshots: true,
};

export const roles = [
  "button",
  "link",
  "checkbox",
  "radio",
  "tab",
  "switch",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "treeitem",
  "summary",
] as const;

const label = z.string().max(512);
const targetSchema = z.object({
  role: z.enum(roles),
  name: label.min(1),
  nestedLabel: z.literal(true).optional(),
  testId: label.optional(),
  domId: label.optional(),
  href: label.optional(),
  group: label.optional(),
});

export type Target = z.infer<typeof targetSchema>;
export type Path = Target[];

export type Control = Target & {
  index: number;
  navigation?: boolean;
  region?: string;
  states: Record<string, string>;
  disabled: boolean;
  skip?: string;
};

export interface Snapshot {
  route: string;
  controls: Control[];
  lines: string[];
  truncated: boolean;
}

const factSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("route"), value: label }),
  z.object({ kind: z.literal("show"), target: targetSchema }),
  z.object({ kind: z.literal("hide"), target: targetSchema }),
  z.object({ kind: z.literal("state"), target: targetSchema, key: label, value: label }),
  z.object({ kind: z.literal("added"), value: label }),
  z.object({ kind: z.literal("removed"), value: label }),
]);

export type Fact = z.infer<typeof factSchema>;

export const observationSchema = z.object({
  status: z.enum([
    "ok",
    "missing",
    "ambiguous",
    "disabled",
    "unreachable",
    "unavailable",
    "blocked",
    "error",
    "unstable",
  ]),
  at: z.number().int().min(0).max(5),
  facts: z.array(factSchema).max(120),
  detail: label.optional(),
  notes: z.array(label).max(20),
  filtered: z.number().int().nonnegative(),
});

export type Observation = z.infer<typeof observationSchema>;
export type Trial = {
  observation: Observation;
  snapshot?: Snapshot;
  image?: string;
};

const checkSchema = z.object({
  id: z.string().regex(/^(?:home|[0-9a-f]{8})$/),
  path: z.array(targetSchema).max(5),
  expected: observationSchema,
  image: z
    .string()
    .max(6_000_000)
    .regex(/^[A-Za-z0-9+/]+=*$/)
    .optional(),
});

export type Check = z.infer<typeof checkSchema>;

const skippedSchema = z.object({
  reason: label,
  count: z.number().int().nonnegative(),
  examples: z.array(label).max(3),
});

export type Skip = z.infer<typeof skippedSchema>;

export const baselineSchema = z
  .object({
    schema: z.literal("clickfork.baseline/1"),
    url: z.string().min(1).max(2048),
    created: label,
    chromium: label,
    settings: settingsSchema,
    checks: z.array(checkSchema).min(1).max(101),
    skipped: z.array(skippedSchema).max(50),
  })
  .superRefine(({ checks }, ctx) => {
    const ids = new Set<string>();
    for (const [i, check] of checks.entries()) {
      if (
        ids.has(check.id) ||
        (i === 0) !== (check.id === "home") ||
        (i === 0) !== (check.path.length === 0) ||
        check.expected.at > check.path.length
      ) {
        ctx.addIssue({ code: "custom", message: "Invalid or duplicate check", path: ["checks", i] });
      }
      ids.add(check.id);
    }
  });

export type Baseline = z.infer<typeof baselineSchema>;

export const grades = ["broken", "changed", "uncertain", "same", "skipped"] as const;
export type Grade = (typeof grades)[number];

export type Verdict = {
  grade: Grade;
  title: string;
  reason: string;
  lost: Fact[];
  gained: Fact[];
};

export type Result = Check &
  Verdict & {
    actual?: Observation;
    afterImage?: string;
    repeated: boolean;
  };

export interface Report {
  schema: "clickfork.report/1";
  before: string;
  after: string;
  created: string;
  recorded: string;
  chromium: string;
  settings: Settings;
  results: Result[];
  skipped: Skip[];
  counts: Record<Grade, number>;
  durationMs: number;
  demo: boolean;
}

export type Progress = (stage: string, done: number, total: number) => void;

export function describePath(path: Path): string {
  return path.length
    ? path.map((step) => step.name + (step.group ? ` (${step.group})` : "")).join(" → ")
    : "Open page";
}

export function asTarget({ role, name, nestedLabel, testId, domId, href, group }: Target): Target {
  return {
    role,
    name,
    ...(nestedLabel && { nestedLabel }),
    ...(testId && { testId }),
    ...(domId && { domId }),
    ...(href && { href }),
    ...(group && { group }),
  };
}
