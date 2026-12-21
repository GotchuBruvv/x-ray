import { registerRootComponent } from "expo";
import { getRandomValues } from "expo-crypto";
import { configureRandom } from "@xray/remote/protocol";
import App from "./App";
configureRandom(getRandomValues);
registerRootComponent(App);
