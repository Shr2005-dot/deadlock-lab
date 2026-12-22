import { Toaster } from "sonner";
import { Layout } from "./components/layout/Layout";

function App() {
  return (
    <>
      <Layout />
      <Toaster
        position="bottom-right"
        toastOptions={{
          className: "bg-card text-card-foreground border",
          duration: 4000,
        }}
      />
    </>
  );
}

export default App;