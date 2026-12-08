#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
export * from "../../__capabilities/device-trust/cli/device-keys.cli.mjs";
import { runCliEntry } from "../../__capabilities/device-trust/cli/device-keys.cli.mjs";
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) { runCliEntry(); }
