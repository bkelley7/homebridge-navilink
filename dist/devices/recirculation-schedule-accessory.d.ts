/**
 * Copyright (c) 2026 tbaur
 *
 * Licensed under the Apache License, Version 2.0
 * See LICENSE file for full license text
 *
 * @fileoverview The recirculation schedule switch.
 *
 * Mirrors the NaviLink app's scheduled-recirculation toggle, with the same
 * sense. **On**: the pump follows the weekly schedule set in the app. **Off**:
 * it recirculates all the time. The schedule itself is never edited here. A
 * HomeKit user who wants "always hot" overnight, or for guests, flips one
 * tile instead of opening the app.
 *
 * ## Only on a heater whose recirculation can follow a schedule
 *
 * `weeklyControl` is reported in every recirculation setting, including None
 * and HotButton, so it cannot decide this on its own. `onDemandUse: 3` means
 * the heater runs an internal or external pump itself, which is the only
 * setting with a schedule to follow; see `ON_DEMAND_USE_PUMP` in
 * `api/channel.ts`. Anywhere else the switch says so once and reports No
 * Response, and a press sends nothing.
 *
 * The heater's Always, Intelligent and Weekly settings look identical in
 * every frame the cloud sends, so this cannot tell them apart. The toggle
 * means something only in Weekly, which the settings page says.
 *
 * ## A press is a read and a write
 *
 * The protocol cannot set the flag alone, so the session reads the schedule
 * and sends it back unchanged with the new flag (see `api/schedule.ts`). If
 * the schedule cannot be read exactly, nothing is sent and the tile springs
 * back. The log says why.
 */
import type { ChannelObservation, RefreshReason } from '../types';
import { BaseAccessory } from './base-accessory';
import type { AccessoryInit } from './host';
/** Scheduled recirculation on or off, as a HomeKit switch. */
export declare class RecirculationScheduleAccessory extends BaseAccessory {
    private readonly service;
    /** The last reason already logged for being unusable, so each is said once. */
    private warnedReason;
    constructor(init: AccessoryInit);
    private readOn;
    private writeOn;
    protected updateFromObservation(observation: ChannelObservation, _reason: RefreshReason): void;
    private restore;
    private warnUnusable;
}
