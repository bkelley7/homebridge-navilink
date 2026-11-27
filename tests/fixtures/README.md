# Fixtures

Recorded responses from a real installation, with every identifying value replaced. The parser is tested against what the cloud actually sends, not against what the shapes in `docs/PROTOCOL.md` imply.

## What is here

| File | Recorded from |
| --- | --- |
| `ncb-240e.channelinfo.json` | An NCB-240E (NG) combi, gateway firmware 4352, on a single-appliance account |
| `ncb-240e.channelstatus.json` | The same appliance, idle: hot water enabled, space heating enabled, nothing firing |
| `npe-240a2.channelinfo.<setting>.json` | An NPE-240A2 tankless water heater (family NPE2, `unitType: 11`, gateway `deviceType: 2`), one capture per recirculation setting on the heater: `none`, `internal-always`, `internal-intelligent`, `internal-weekly`, `external-always`, `external-intelligent`, `external-weekly`, `external-hotbutton` |
| `npe-240a2.channelstatus.external-weekly.json` | The same appliance set to External with Weekly, idle, with the NaviLink app's schedule toggle on (`weeklyControl: 1`) |
| `npe-240a2.channelstatus.external-weekly-schedule-off.json` | The same setting with the app's schedule toggle off (`weeklyControl: 2`) |
| `npe-240a2.weeklyschedule.json` | The `res/weeklyschedule` answer to a `0x01000006` read, from the same NPE-240A2, with scheduled recirculation enabled (`weeklyControl: 1`) |

The NPE-240A2 is the other half of the "a water heater fills in the heating fields anyway" story: it reports `heatControl: 1` with `setupHeatTempMin` and `setupHeatTempMax` both `32`, which is a placeholder and not a range. Its `onDemandUse` is not a plain flag: `2` for no recirculation, `1` for a HotButton, `3` for a pump the heater runs itself. The eight `channelinfo` captures pin that table. Within Internal, and within External, the Always, Intelligent and Weekly captures are identical in every field except one: `DHWUse` reads `1` in the Internal Always capture alone, which was taken while water was flowing (its status showed `operationMode: 32` and a flow rate of 17). That is a reading of the moment, not the setting, and the cloud gives no way to tell those three settings apart.

The NPE-240A2 schedule keeps its recorded shape exactly: seven days listed 1 to 7, two slots on days 1 and 7 and six on the others, alternating on and off, with `totalDayCount`. The **times** have been changed. A recirculation schedule is a fair map of when a household is at home, which is not something a fixture needs to publish.

The NCB-240E is worth describing, because several of its readings are only meaningful in context. It has **no recirculation pump** (`onDemandUse` and `recirculationUse` both read `2`) and **no outdoor sensor** (`outdoorTemperature` reads `0`), which is what makes it the right fixture for testing that absent hardware is detected rather than reported as zero. It reports in **Fahrenheit** (`temperatureType: 2`), which is the harder of the two scales to convert for HomeKit.

## The values that were replaced

Every fixture uses the same substitutions, which are the ones the documentation uses too:

| Real value | In a fixture |
| --- | --- |
| Gateway MAC | `a1b2c3d4e5f6` |
| Account sequence number | `100000` |
| Home sequence number | `200000` |
| Device name | `Zone One` |
| Email address | `someone@example.com` |
| `sessionID` | A synthetic value from `1700000000`, in the same shape as recorded |

`sessionID` is the request time the gateway echoes back, so a real one says when the capture was taken, to the second. Keep its shape when replacing it: the gateway truncates it from milliseconds to seconds (see `docs/PROTOCOL.md`), which is why the NPE-240A2 files carry ten digits. `pseudonymise.js` does not rewrite it, because it is not a fixed value a map can name; replace it by hand.

**A raw capture must never be committed.** It carries the gateway MAC, which is the appliance's address in every MQTT topic, so it is a capability as well as an identifier. From `device/info` it also carries the installation's street address and coordinates. `scripts/capture-fixture.js` writes to `tests/fixtures/raw/`, which is git-ignored, and `scripts/pseudonymise.js` rewrites a capture and then proves that no mapped value survived.

`clientID` embeds the gateway MAC in a different form from `response.macAddress`. The pseudonymiser checks its own output instead of trusting the list of fields it was told about, and `tests/unit/fixtures.test.ts` fails the build if a MAC that is not the documented example appears anywhere in this directory.
