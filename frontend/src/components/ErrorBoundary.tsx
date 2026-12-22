import * as React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "./ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** Short label for what failed, e.g. "Simulator". Defaults to "This view". */
  fallbackTitle?: string;
  /** Called when the user clicks "Try again" (after local state clears). */
  onReset?: () => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catch-all boundary so a render crash in one view/canvas degrades to a
 * recoverable card instead of blanking the whole app. "Try again" clears
 * the captured error and remounts the children; if they throw again the
 * boundary simply catches again.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[ErrorBoundary] ${this.props.fallbackTitle ?? "view"} crashed:`, error, info.componentStack);
  }

  handleReset = (): void => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  render(): React.ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <Card className="border-destructive/50" role="alert">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-5 w-5" />
            {this.props.fallbackTitle ?? "This view"} hit an unexpected error
          </CardTitle>
          <CardDescription className="break-words">{error.message}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" size="sm" onClick={this.handleReset} className="gap-2">
            <RotateCcw className="h-4 w-4" /> Try again
          </Button>
        </CardContent>
      </Card>
    );
  }
}
