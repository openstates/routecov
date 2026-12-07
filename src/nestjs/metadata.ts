// Nest stores decorator metadata with reflect-metadata, which @nestjs/core loads, so
// `Reflect.getMetadata()` exists whenever the adapter runs. It is typed here because
// routecov does not depend on reflect-metadata's global declarations.
interface ReflectWithMetadata {
  getMetadata(metadataKey: unknown, target: object): unknown;
}

export function getMetadata(metadataKey: string, target: object): unknown {
  return (Reflect as unknown as ReflectWithMetadata).getMetadata(metadataKey, target);
}
