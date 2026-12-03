// Extensionless relative import, as in projects that rely on a bundler-style resolver.
import { rules } from './config-lib/rules';

interface SpikeConfig {
  labels: string[];
}

const config: SpikeConfig = { labels: rules.map((rule) => rule.label) };

export default config;
