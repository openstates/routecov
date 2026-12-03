// An enum is not erasable TypeScript syntax, so loading this file shows whether a loader
// transforms TypeScript or only strips types.
export enum Tier {
  Critical,
  Core,
}

export interface Rule {
  label: string;
  tier: Tier;
}

export const rules: Rule[] = [
  { label: 'tier-0', tier: Tier.Critical },
  { label: 'tier-1', tier: Tier.Core },
];
