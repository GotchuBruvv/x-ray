import React from "react";
import { CameraView, useCameraPermissions } from "expo-camera";

/** Asks for the camera. False when the person says no or there is none. */
export function useScanner() {
  const [permission, ask] = useCameraPermissions();
  return async () => permission?.granted || (await ask().catch(() => null))?.granted === true;
}
export function Scanner({ onCode, onFail }: { onCode: (text: string) => void; onFail: () => void }) {
  return <CameraView style={{ width: "100%", height: 300 }} facing="back" onMountError={onFail} barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={(e) => onCode(e.data)} />;
}
