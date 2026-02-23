# ESP32 BLE WebApp
##
A web-based application to control GPIO and RGB LED on an ESP32 via Web Bluetooth, and collect multi-channel analog sensor data with historical plotting and time-range filtering.

## Features

- **GPIO Control**: Toggle GPIO pins on/off via BLE buttons.
- **RGB LED (WS2812)**: Control NeoPixel LED color with preset buttons and a color picker.
- **4-Channel Analog Data**: Collect readings from analog channels A0, A1, A2, A3 at 1 Hz.
- **Real-time Plotting**: Plot all 4 channels on a live Chart.js graph.
- **Historical Data Storage**: All sensor data is stored in-memory with timestamps.
- **Time Range Filtering**: Select start/end times to plot a specific window of historical data.

## Files

- `index.html` — UI (GPIO buttons, RGB controls, time range filter, chart canvas)
- `js/app.js` — Web Bluetooth logic, data collection, storage, and charting
- `css/styles.css` — basic styles
- `esp32_firmware/ble_gpio/ble_gpio.ino` — ESP32 firmware (BLE server, GPIO, WS2812, analog reads)

## Quick Start

1. Flash the ESP32 sketch in `esp32_firmware/ble_gpio/ble_gpio.ino` (ensure UUIDs match).
2. Serve this folder on `localhost` (Web Bluetooth works on `localhost` without HTTPS):
   ```bash
   cd /Users/bmhegde/Documents/programing/esp32_ble_webApp
   python3 -m http.server 8000
   ```
3. Open `http://localhost:8000` in Chrome/Edge.
4. Click **Connect**, select the ESP32 device, then:
   - Use **GPIO buttons** to toggle pins.
   - Use **RGB buttons** or the color picker to set LED color.
   - The chart will plot A0–A3 analog readings in real-time.
   - Set **Start** and **End** times to filter and view historical data.

## Analog Channel Mapping

The firmware reads from ESP32 ADC pins:
- `A0` → ADC pin 0
- `A1` → ADC pin 1
- `A2` → ADC pin 2
- `A3` → ADC pin 3

Adjust these in `esp32_firmware/ble_gpio/ble_gpio.ino` if using a different board.

## Notes

- Ensure firmware and webapp UUIDs match (SERVICE_UUID in both).
- The WS2812 data pin is GPIO 8; adjust `LED_PIN` in the firmware if needed.
- Data is stored in-memory; refresh the page will clear the history.
- Browsers require secure context for Web Bluetooth; `localhost` is allowed without HTTPS.
