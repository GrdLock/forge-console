# platform

The device interface: buttons, touch, talk button and mic, battery, heat and fan, Wi-Fi, storage, and the active profile. The simulator implements it on a PC; Linux services implement it on the device. Production code depends on this, never on `simulator/`. Phase 0, sessions 5 and 6. See docs/architecture.md.
