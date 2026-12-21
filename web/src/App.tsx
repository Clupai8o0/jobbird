// The jobbird app (ported from docs/ui-directions/a7-field-guide.html). Map of the code: ARCHITECTURE.md.
import { BackendProvider } from "./backend";
import { AppProvider } from "./store";
import { KeysProvider } from "./shell/keys";
import { Shell } from "./shell/Shell";

export default function App() {
  return (
    <BackendProvider>
      <AppProvider>
        <KeysProvider>
          <Shell />
        </KeysProvider>
      </AppProvider>
    </BackendProvider>
  );
}
