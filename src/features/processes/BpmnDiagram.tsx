import { useEffect, useRef, useState, type CSSProperties } from 'react';
import NavigatedViewer from 'bpmn-js/lib/NavigatedViewer';
import 'bpmn-js/dist/assets/diagram-js.css';
import { useChartTheme } from '@/lib/useChartTheme';

/** Minimal views of the diagram-js services the dashboard uses. */
interface CanvasLike {
  zoom(level: 'fit-viewport' | number, center?: 'auto'): number;
  addMarker(element: string, marker: string): void;
  removeMarker(element: string, marker: string): void;
}
interface OverlaysLike {
  add(
    element: string,
    type: string,
    overlay: { position: Record<string, number>; html: HTMLElement },
  ): string;
  remove(filter: { type?: string }): void;
}
interface DiagramElement {
  id: string;
  type: string;
  businessObject?: { name?: string; sourceRef?: { id: string }; targetRef?: { id: string } };
}
interface RegistryLike {
  getAll(): DiagramElement[];
  get(id: string): DiagramElement | undefined;
}
interface EventBusLike {
  on(event: string, callback: (e: { element: DiagramElement }) => void): void;
}

export interface DiagramInfo {
  /** Ids of every element in the diagram. */
  ids: Set<string>;
  flows: Array<{ id: string; sourceId: string; targetId: string }>;
}

export interface DiagramOverlay {
  activityId: string;
  /** Built with textContent only (labels come from the engine and are untrusted). */
  render: () => HTMLElement;
  position?: Record<string, number>;
}

export interface BpmnDiagramProps {
  xml: string;
  /** Accessible name, e.g. "Order fulfillment diagram with average duration per activity". */
  label: string;
  /** CSS class -> element ids. */
  markers?: Record<string, readonly string[]>;
  overlays?: readonly DiagramOverlay[];
  selectedId?: string | null;
  onSelect?: (activityId: string) => void;
  onImported?: (info: DiagramInfo) => void;
  height?: number;
  testId?: string;
}

/**
 * Read-only BPMN viewer (bpmn-js NavigatedViewer: pan and zoom). Colors follow the current scheme; heat
 * fills come from --heat-* custom properties set on the container. Recreated when the scheme changes.
 */
export function BpmnDiagram({
  xml,
  label,
  markers,
  overlays,
  selectedId,
  onSelect,
  onImported,
  height = 420,
  testId,
}: BpmnDiagramProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<NavigatedViewer | null>(null);
  const [ready, setReady] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const theme = useChartTheme();
  const onSelectRef = useRef(onSelect);
  const onImportedRef = useRef(onImported);
  useEffect(() => {
    onSelectRef.current = onSelect;
    onImportedRef.current = onImported;
  });

  // Create the viewer and import the diagram.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const viewer = new NavigatedViewer({
      container,
      bpmnRenderer: {
        defaultFillColor: theme.chrome.diagramFill,
        defaultStrokeColor: theme.chrome.diagramStroke,
        defaultLabelColor: theme.chrome.textPrimary,
      },
    } as ConstructorParameters<typeof NavigatedViewer>[0]);
    viewerRef.current = viewer;
    let cancelled = false;
    viewer
      .importXML(xml)
      .then(() => {
        if (cancelled) return;
        const canvas = viewer.get('canvas') as CanvasLike;
        canvas.zoom('fit-viewport', 'auto');
        const registry = viewer.get('elementRegistry') as RegistryLike;
        const all = registry.getAll();
        onImportedRef.current?.({
          ids: new Set(all.map((e) => e.id)),
          flows: all
            .filter(
              (e) =>
                e.type === 'bpmn:SequenceFlow' && e.businessObject?.sourceRef && e.businessObject?.targetRef,
            )
            .map((e) => ({
              id: e.id,
              sourceId: e.businessObject!.sourceRef!.id,
              targetId: e.businessObject!.targetRef!.id,
            })),
        });
        (viewer.get('eventBus') as EventBusLike).on('element.click', (e) => {
          if (e.element.type !== 'bpmn:Process' && !e.element.type.endsWith('Flow')) {
            onSelectRef.current?.(e.element.id);
          }
        });
        setError(null);
        setReady((n) => n + 1);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not render the diagram');
      });
    return () => {
      cancelled = true;
      viewer.destroy();
      viewerRef.current = null;
    };
  }, [xml, theme.chrome]);

  // Markers and overlays: re-applied whenever inputs change.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !ready) return;
    const canvas = viewer.get('canvas') as CanvasLike;
    const registry = viewer.get('elementRegistry') as RegistryLike;
    const overlayService = viewer.get('overlays') as OverlaysLike;
    const applied: Array<[string, string]> = [];
    for (const [cls, ids] of Object.entries(markers ?? {})) {
      for (const id of ids) {
        if (!registry.get(id)) continue;
        canvas.addMarker(id, cls);
        applied.push([id, cls]);
      }
    }
    if (selectedId && registry.get(selectedId)) {
      canvas.addMarker(selectedId, 'is-selected');
      applied.push([selectedId, 'is-selected']);
    }
    for (const o of overlays ?? []) {
      if (!registry.get(o.activityId)) continue;
      overlayService.add(o.activityId, 'insights', {
        position: o.position ?? { bottom: -6, left: 0 },
        html: o.render(),
      });
    }
    return () => {
      for (const [id, cls] of applied) canvas.removeMarker(id, cls);
      overlayService.remove({ type: 'insights' });
    };
  }, [ready, markers, overlays, selectedId]);

  const heatVars = Object.fromEntries(
    theme.sequential.flatMap((c, i) => [
      [`--heat-${i}`, c],
      [`--heat-ink-${i}`, theme.sequentialInk[i]],
    ]),
  ) as CSSProperties;

  return (
    <div className="bpmn-diagram" data-testid={testId}>
      {error && (
        <p className="panel-state__hint" role="alert">
          The diagram could not be rendered: {error}
        </p>
      )}
      <div
        ref={containerRef}
        className="bpmn-diagram__canvas"
        role="group"
        aria-label={label}
        style={{ height, ...heatVars }}
        data-ready={ready ? '' : undefined}
      />
    </div>
  );
}
