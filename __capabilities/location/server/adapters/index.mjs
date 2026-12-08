/** Location adapters, for this capability's composition. */
export { SystemClock } from './SystemClock.mjs';
export { HarvesterHealthSourceSink, LOCATION_HEALTH_PREFIX } from './HarvesterHealthSourceSink.mjs';
export { HomeAssistantPresenceWitness } from './HomeAssistantPresenceWitness.mjs';
export { createMemoryLocationStore, MemoryLocationData, MemoryTimelineSource } from './MemoryLocationStore.mjs';
export { createGeoPulseStore } from './geopulse/GeoPulseLocationStore.mjs';
