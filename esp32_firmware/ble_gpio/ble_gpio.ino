/*
  Simple ESP32 BLE peripheral that exposes a service with two characteristics:
  - control char (write) expects ASCII "pin,value" lines (e.g. "2,1")
  - notify char (notify) sends ASCII numeric sensor readings periodically

  Make sure the SERVICE_UUID and characteristic UUIDs match the webapp.
*/

#include <BLEDevice.h>

// UUIDs must match the web client
static BLEUUID serviceUUID("12345678-1234-5678-1234-56789abcdef0");
static BLEUUID controlCharUUID("12345678-1234-5678-1234-56789abcdef1");
static BLEUUID notifyCharUUID("12345678-1234-5678-1234-56789abcdef2");

BLEServer *pServer = nullptr;
BLECharacteristic *pControlChar = nullptr;
BLECharacteristic *pNotifyChar = nullptr;

class ControlCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *pChar) override {
    String val = pChar->getValue();
    if (val.length() == 0) return;
    // expected format: "pin,value" e.g. "2,1"
    int comma = val.indexOf(',');
    if (comma == std::string::npos) return;
    int pin = atoi(val.substring(0, comma).c_str());
    int state = atoi(val.substring(comma + 1).c_str());
    pinMode(pin, OUTPUT);
    digitalWrite(pin, state ? HIGH : LOW);
      Serial.println(val);

  }
};

void setup() {
  Serial.begin(115200);
  BLEDevice::init("ESP32-BLE-GPIO");
  pServer = BLEDevice::createServer();
  BLEService *pService = pServer->createService(serviceUUID);

  pControlChar = pService->createCharacteristic(controlCharUUID, BLECharacteristic::PROPERTY_WRITE);
  pControlChar->setCallbacks(new ControlCallbacks());

  pNotifyChar = pService->createCharacteristic(notifyCharUUID, BLECharacteristic::PROPERTY_NOTIFY);

  pService->start();
  BLEAdvertising *pAdvertising = BLEDevice::getAdvertising();
  pAdvertising->addServiceUUID(serviceUUID);
  pAdvertising->start();
  Serial.println("BLE GPIO server started");
}

unsigned long lastMillis = 0;

void loop() {
  unsigned long now = millis();
  if (now - lastMillis >= 1000) {
    lastMillis = now;
    // example sensor value: analogRead on pin 34 (if available) or random number
    int value = analogRead(3);
    if (value < 0) value = random(0, 1023);
    char buf[32];
    int n = snprintf(buf, sizeof(buf), "%d", value);
    pNotifyChar->setValue((uint8_t*)buf, n);
    pNotifyChar->notify();
  }
}
