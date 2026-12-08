/**
 * HomeAssistantDeviceAdapter - Device control via Home Assistant scripts
 *
 * Implements IDeviceControl port using Home Assistant scripts for power control.
 * Supports multiple displays per device with configurable on/off/volume scripts.
 *
 * @module adapters/devices
 */

import { InfrastructureError } from '#system/utils/errors/index.mjs';

/**
 * @typedef {Object} DisplayConfig
 * @property {string} provider - Always 'homeassistant'
 * @property {string} on_script - Script entity to turn on display
 * @property {string} off_script - Script entity to turn off display
 * @property {string} [volume_script] - Script entity to set volume
 */

import { IDeviceControl } from '#apps/devices/ports/IDeviceControl.mjs';

export class HomeAssistantDeviceAdapter extends IDeviceControl {
  #gateway;
  #displays;
  #logger;
  #waitOptions;
  #powerOnWaitOptions;
  #scriptRunTimeoutMs;
  #metrics;

  /**
   * @param {Object} config
   * @param {Object.<string, DisplayConfig>} config.displays - Display configurations keyed by display ID
   * @param {Object} deps
   * @param {Object} deps.gateway - IHomeAutomationGateway implementation
   * @param {Object} [deps.logger]
   */
  constructor(config, deps = {}) {
    super();
    if (!deps.gateway) {
      throw new InfrastructureError('HomeAssistantDeviceAdapter requires gateway', {
        code: 'MISSING_DEPENDENCY',
        dependency: 'gateway'
      });
    }

    this.#gateway = deps.gateway;
    this.#displays = config.displays || {};
    this.#logger = deps.logger || console;
    this.#waitOptions = {
      timeoutMs: config.waitOptions?.timeoutMs ?? 30000,
      pollIntervalMs: config.waitOptions?.pollIntervalMs ?? 2000
    };
    this.#powerOnWaitOptions = {
      timeoutMs: config.powerOnWaitOptions?.timeoutMs ?? 8000,
      pollIntervalMs: config.powerOnWaitOptions?.pollIntervalMs ?? 1500
    };
    // How long a still-running on-script may take before a retry re-calls it.
    this.#scriptRunTimeoutMs = config.powerOnWaitOptions?.scriptRunTimeoutMs ?? 90000;

    this.#metrics = {
      startedAt: Date.now(),
      operations: { on: 0, off: 0 }
    };
  }

  // =============================================================================
  // IDeviceControl Implementation
  // =============================================================================

  /**
   * Power on displays
   * @param {string} [displayId] - Specific display, or all if not specified
   * @returns {Promise<Object>}
   */
  async powerOn(displayId) {
    const startTime = Date.now();

    if (displayId) {
      const display = this.#displays[displayId];
      if (!display) {
        return { ok: false, error: `Display '${displayId}' not found` };
      }
      return this.#powerOnDisplay(displayId, display, startTime);
    }

    // Power on all displays
    const results = await Promise.all(
      Object.entries(this.#displays).map(([id, config]) =>
        this.#powerOnDisplay(id, config, startTime)
      )
    );

    const allOk = results.every(r => r.ok);
    const anyVerified = results.some(r => r.verified === true);
    const anyVerifyFailed = results.some(r => r.verifyFailed === true);
    const allUnverifiedSkipped = !anyVerified &&
      results.every(r => r.verified === true || r.verifySkipped === 'no_state_sensor');
    this.#metrics.operations.on++;

    return {
      ok: allOk,
      displays: results,
      verified: anyVerified,
      verifyFailed: anyVerifyFailed,
      ...(allUnverifiedSkipped && { verifySkipped: 'no_state_sensor' }),
      attempts: Math.max(...results.map(r => r.attempts || 0)),
      elapsedMs: Date.now() - startTime
    };
  }

  /**
   * Power off displays
   * @param {string} [displayId] - Specific display, or all if not specified
   * @returns {Promise<Object>}
   */
  async powerOff(displayId) {
    const startTime = Date.now();

    if (displayId) {
      const display = this.#displays[displayId];
      if (!display) {
        return { ok: false, error: `Display '${displayId}' not found` };
      }
      return this.#powerOffDisplay(displayId, display, startTime);
    }

    // Power off all displays
    const results = await Promise.all(
      Object.entries(this.#displays).map(([id, config]) =>
        this.#powerOffDisplay(id, config, startTime)
      )
    );

    const allOk = results.every(r => r.ok);
    this.#metrics.operations.off++;

    return {
      ok: allOk,
      displays: results,
      elapsedMs: Date.now() - startTime
    };
  }

  /**
   * Get state of all displays
   * @returns {Promise<Object>}
   */
  async getState() {
    const displayStates = {};

    for (const [displayId, config] of Object.entries(this.#displays)) {
      if (config.state_sensor) {
        const state = await this.#gateway.getState(config.state_sensor);
        displayStates[displayId] = state?.state || 'unknown';
      } else {
        displayStates[displayId] = 'unknown';
      }
    }

    return {
      state: Object.values(displayStates).includes('on') ? 'on' : 'off',
      displays: displayStates
    };
  }

  /**
   * Set volume via HA script
   * @param {number} level - Volume level 0-100
   * @returns {Promise<Object>}
   */
  async setVolume(level) {
    // Find first display with volume script
    for (const [displayId, config] of Object.entries(this.#displays)) {
      if (config.volume_script) {
        this.#logger.info?.('device.ha.setVolume', { displayId, level });
        const result = await this.#gateway.runScript(config.volume_script);
        return {
          ok: result.ok,
          displayId,
          level,
          error: result.error
        };
      }
    }

    return { ok: false, error: 'No volume script configured' };
  }

  /**
   * Check if this adapter provides volume control
   * @returns {boolean}
   */
  hasVolumeControl() {
    return Object.values(this.#displays).some(d => d.volume_script);
  }

  /**
   * Get list of display IDs
   * @returns {string[]}
   */
  getDisplayIds() {
    return Object.keys(this.#displays);
  }

  // =============================================================================
  // Private Methods
  // =============================================================================

  /**
   * Power on a single display
   * @private
   */
  async #powerOnDisplay(displayId, config, startTime) {
    const maxAttempts = config.powerOnRetries ?? 2;
    const sensor = config.state_sensor;

    this.#logger.info?.('device.ha.powerOn', { displayId, script: config.on_script, sensor, maxAttempts });

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const scriptResult = await this.#gateway.runScript(config.on_script);

      if (!scriptResult.ok) {
        return {
          ok: false,
          displayId,
          action: 'on',
          error: scriptResult.error,
          elapsedMs: Date.now() - startTime
        };
      }

      // If no state sensor configured, trust the script result (legacy behavior)
      if (!sensor) {
        this.#logger.info?.('device.ha.powerOn.noSensor', { displayId, attempt });
        return {
          ok: true,
          displayId,
          action: 'on',
          verified: false,
          verifySkipped: 'no_state_sensor',
          elapsedMs: Date.now() - startTime
        };
      }

      // Poll state sensor to verify display actually turned on
      const waitResult = await this.#gateway.waitForState(sensor, 'on', {
        timeoutMs: this.#powerOnWaitOptions.timeoutMs,
        pollIntervalMs: this.#powerOnWaitOptions.pollIntervalMs
      });

      if (waitResult.reached) {
        this.#logger.info?.('device.ha.powerOn.verified', {
          displayId, attempt, elapsedMs: Date.now() - startTime
        });
        return {
          ok: true,
          displayId,
          action: 'on',
          verified: true,
          attempt,
          elapsedMs: Date.now() - startTime
        };
      }

      // State not reached — but the script may still be working through its
      // own recovery (IR retries, plug restore). Re-calling it now interrupts
      // that recovery (a `mode: restart` script starts over; on 2026-12-08 the
      // re-calls power-cycled the office TV twice and it never woke). Let the
      // script finish, then judge by the sensor.
      const settled = await this.#awaitScriptFinish(config.on_script, sensor, displayId, attempt);
      if (settled?.state === 'on') {
        this.#logger.info?.('device.ha.powerOn.verified', {
          displayId, attempt, afterScript: true, elapsedMs: Date.now() - startTime
        });
        return {
          ok: true,
          displayId,
          action: 'on',
          verified: true,
          attempt,
          elapsedMs: Date.now() - startTime
        };
      }

      // State not reached — log and retry (unless last attempt)
      this.#logger.warn?.('device.ha.powerOn.verifyFailed', {
        displayId, attempt, maxAttempts,
        sensorState: waitResult.finalState,
        elapsedMs: Date.now() - startTime
      });
    }

    // All attempts exhausted — display did not turn on
    this.#logger.error?.('device.ha.powerOn.allAttemptsFailed', {
      reason: 'state-sensor-never-reported-on',
      displayId, maxAttempts, elapsedMs: Date.now() - startTime
    });

    return {
      ok: false,
      displayId,
      action: 'on',
      verified: false,
      verifyFailed: true,
      attempts: maxAttempts,
      elapsedMs: Date.now() - startTime,
      error: 'Display did not respond after power-on verification'
    };
  }

  /**
   * If the on-script is still running, wait for it to finish (bounded), then
   * read the state sensor once. Returns null when the script was not running
   * or its state could not be read — the caller then retries as before.
   * @private
   */
  async #awaitScriptFinish(scriptId, sensor, displayId, attempt) {
    if (typeof scriptId !== 'string' || !scriptId) return null;
    const entityId = scriptId.startsWith('script.') ? scriptId : `script.${scriptId}`;
    const script = await this.#gateway.getState?.(entityId);
    if (script?.state !== 'on') return null;

    this.#logger.info?.('device.ha.powerOn.awaitingScript', { displayId, attempt, script: entityId });
    const finished = await this.#gateway.waitForState(entityId, 'off', {
      timeoutMs: this.#scriptRunTimeoutMs,
      pollIntervalMs: this.#powerOnWaitOptions.pollIntervalMs
    });
    if (!finished.reached) {
      this.#logger.warn?.('device.ha.powerOn.scriptStillRunning', {
        displayId, attempt, script: entityId, elapsedMs: finished.elapsedMs
      });
    }
    return this.#gateway.getState?.(sensor) ?? null;
  }

  /**
   * Power off a single display
   * @private
   */
  async #powerOffDisplay(displayId, config, startTime) {
    this.#logger.info?.('device.ha.powerOff', { displayId, script: config.off_script });

    const result = await this.#gateway.runScript(config.off_script);

    return {
      ok: result.ok,
      displayId,
      action: 'off',
      elapsedMs: Date.now() - startTime,
      error: result.error
    };
  }
}

export default HomeAssistantDeviceAdapter;
