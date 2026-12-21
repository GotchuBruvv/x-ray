import { highlight } from "./highlight";

self.onmessage = ({ data }) => {
  const { source, language, size } = data;
  self.postMessage(highlight(source, language, size));
};
