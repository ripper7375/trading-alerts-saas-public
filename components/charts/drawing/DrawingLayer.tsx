'use client';

/**
 * DrawingLayer — wires the DrawingEngine to a chart + series and renders the
 * Toolbar.
 *
 * Mounting contract: render this INSIDE the same `position: relative` wrapper
 * that holds the chart container, after the chart + series exist.
 *
 * Presses: the engine takes them only while a tool is armed or a mark is
 * selected/being edited, heard on the chart's own element; otherwise the chart
 * has them to itself and keeps its normal pan/zoom. Idle selection is handled
 * via the chart's `subscribeClick`.
 *
 * @module components/charts/drawing/DrawingLayer
 */

import {
  CrosshairMode,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type Time,
} from 'lightweight-charts';
import { useSession } from 'next-auth/react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { usePresentation } from '@/components/workspace/presentation-context';

import { AlertDialog, type LineAlertValues } from './AlertDialog';
import { AlertsPanel } from './AlertsPanel';
import { DrawingEngine } from './engine/DrawingEngine';
import { PointerController } from './engine/PointerController';
import {
  createDrawingPersistence,
  createInMemoryPersistence,
  type DrawingPersistence,
} from './persistence';
import { StyleEditor } from './StyleEditor';
import { onStyleEditRequest } from './styleEditRequest';
import { Toolbar } from './Toolbar';
import { type Tier } from './tierUsage';
import type { DrawingStyle, DrawingType, MarkSnapshot } from './types';

interface DrawingLayerProps {
  chart: IChartApi;
  series: ISeriesApi<'Candlestick'>;
  symbol: string;
  timeframe: string;
  /** Canvas height in px, so the toolbar can lay itself out to fit. */
  chartHeight?: number;
  /** Optional: receive snapshots when marks change (in addition to autosave). */
  onMarksChange?: (snapshots: MarkSnapshot[]) => void;
  hideToolbar?: boolean;
  externalTool?: DrawingType | null;
  onActiveToolChange?: (tool: DrawingType | null) => void;
  /** Whether a drawing of this chart is selected, for a toolbar outside it. */
  onSelectionChange?: (hasSelection: boolean) => void;
}

export function DrawingLayer({
  chart,
  series,
  symbol,
  timeframe,
  chartHeight,
  onMarksChange,
  hideToolbar = false,
  externalTool,
  onActiveToolChange,
  onSelectionChange,
}: DrawingLayerProps): React.JSX.Element {
  const engineRef = useRef<DrawingEngine | null>(null);
  const persistenceRef = useRef<DrawingPersistence | null>(null);
  // The parent passes new callbacks on every render (a press on the chart is
  // one). Read through refs: an engine rebuilt for them would take every mark
  // off the chart until it was loaded again.
  const onMarksChangeRef = useRef(onMarksChange);
  onMarksChangeRef.current = onMarksChange;
  const onActiveToolChangeRef = useRef(onActiveToolChange);
  onActiveToolChangeRef.current = onActiveToolChange;
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;

  const [activeTool, setActiveTool] = useState<DrawingType | null>(null);
  const [hasSelection, setHasSelection] = useState(false);
  const [canAddAlert, setCanAddAlert] = useState(false);

  const [alertOpen, setAlertOpen] = useState(false);
  const [alertLevels, setAlertLevels] = useState<
    { id: string; label: string }[]
  >([]);
  const [alertSubmitting, setAlertSubmitting] = useState(false);
  const [alertError, setAlertError] = useState<string | null>(null);
  const alertDrawingLocalId = useRef<string | null>(null);

  const [styleOpen, setStyleOpen] = useState(false);
  const [styleType, setStyleType] = useState<DrawingType | null>(null);
  const [styleValue, setStyleValue] = useState<DrawingStyle | null>(null);

  const [alertsPanelOpen, setAlertsPanelOpen] = useState(false);
  const [drawingCount, setDrawingCount] = useState(0);
  const [alertsRefreshKey, setAlertsRefreshKey] = useState(0);

  const { data: session } = useSession();
  // presentation mode (`/terminal-ads`): drawings live in memory only, nothing is saved or alerted
  const presentation = usePresentation() !== null;
  const tier: Tier = presentation
    ? 'PRO'
    : session?.user?.tier === 'PRO' || session?.user?.tier === 'FREE'
      ? session.user.tier
      : 'FREE';

  // does nothing while no drawing of this chart is selected
  const openStyleEditor = useCallback((): void => {
    const engine = engineRef.current;
    if (!engine) return;
    const style = engine.getSelectedStyle();
    if (!style) return;
    setStyleType(engine.getSelectedType());
    setStyleValue(style);
    setStyleOpen(true);
  }, []);

  // the toolbar above two stacked charts asks for the editor from outside
  useEffect(() => onStyleEditRequest(openStyleEditor), [openStyleEditor]);

  useEffect(() => {
    // a tool is armed, or a mark is selected or being drawn
    let active = false;
    // The magnet pins the crosshair to the close, but a point is placed under
    // the pointer: while the engine is active the crosshair follows the pointer.
    let restingCrosshair: CrosshairMode | null = null;
    const onActiveChange = (next: boolean): void => {
      active = next;
      if (next && restingCrosshair === null) {
        restingCrosshair = chart.options().crosshair.mode;
        chart.applyOptions({ crosshair: { mode: CrosshairMode.Normal } });
      } else if (!next && restingCrosshair !== null) {
        chart.applyOptions({ crosshair: { mode: restingCrosshair } });
        restingCrosshair = null;
      }
    };

    let cancelled = false;
    const persistence = presentation
      ? createInMemoryPersistence()
      : createDrawingPersistence(symbol, timeframe);
    persistenceRef.current = persistence;

    const engine = new DrawingEngine(chart, series, {
      onOverlayActiveChange: onActiveChange,
      onSelectionChange: (id) => {
        setHasSelection(id !== null);
        setCanAddAlert(
          id !== null && engine.getSelectedAlertLevels().length > 0
        );
        onSelectionChangeRef.current?.(id !== null);
      },
      onActiveToolChange: (tool) => {
        setActiveTool(tool);
        onActiveToolChangeRef.current?.(tool);
      },
      onMarksChange: (snaps) => {
        void persistence.sync(snaps); // autosave (create/update/delete diff)
        setDrawingCount(snaps.length);
        onMarksChangeRef.current?.(snaps);
      },
    });
    engineRef.current = engine;

    // Load saved drawings for this symbol/timeframe.
    void persistence.load().then((snaps) => {
      if (cancelled) return;
      if (snaps.length > 0) engine.loadMarks(snaps);
      setDrawingCount(snaps.length);
    });

    const pointer = new PointerController(
      chart.chartElement(),
      engine,
      (x, y) => {
        if (!active) return false;
        // not on the price scale or the time scale
        const pane = chart.paneSize();
        return x < pane.width && y < pane.height;
      }
    );

    const clickHandler = (param: MouseEventParams<Time>): void => {
      // the click that ends a press the engine took is not a new selection
      if (!param.point || pointer.tookLastPress()) return;
      engine.handleSelectAt(param.point.x, param.point.y);
    };
    chart.subscribeClick(clickHandler);

    return (): void => {
      cancelled = true;
      chart.unsubscribeClick(clickHandler);
      pointer.destroy();
      engine.destroy();
      engineRef.current = null;
      persistenceRef.current = null;
      // the drawings leave with the engine, and the selection with them
      onSelectionChangeRef.current?.(false);
    };
  }, [chart, series, symbol, timeframe, presentation]);

  useEffect(() => {
    if (externalTool !== undefined && engineRef.current) {
      engineRef.current.setActiveTool(externalTool);
      setActiveTool(externalTool);
    }
  }, [externalTool]);

  const handleSelectTool = (tool: DrawingType | null): void => {
    setActiveTool(tool);
    engineRef.current?.setActiveTool(tool);
  };

  const handleDelete = (): void => {
    engineRef.current?.deleteSelected();
  };

  const handleAddAlert = (): void => {
    // V8: line alerts are PRO-exclusive (server enforces too); a presentation saves nothing to alert on.
    if (tier !== 'PRO' || presentation) return;
    const engine = engineRef.current;
    if (!engine) return;
    const levels = engine.getSelectedAlertLevels();
    if (levels.length === 0) return;
    alertDrawingLocalId.current = engine.getSelectedId();
    setAlertLevels(levels);
    setAlertError(null);
    setAlertOpen(true);
  };

  const handleAlertSubmit = async (values: LineAlertValues): Promise<void> => {
    const persistence = persistenceRef.current;
    const localId = alertDrawingLocalId.current;
    if (!persistence || !localId) return;

    setAlertSubmitting(true);
    setAlertError(null);
    try {
      const drawingId = await persistence.resolveServerId(localId);
      if (!drawingId) {
        setAlertError('Drawing is still saving — try again in a moment.');
        return;
      }
      const res = await fetch('/api/alerts/line', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ drawingId, ...values }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          message?: string;
          error?: string;
        };
        setAlertError(data.message ?? data.error ?? 'Failed to create alert.');
        return;
      }
      setAlertOpen(false);
      setAlertsRefreshKey((k) => k + 1);
      setAlertsPanelOpen(true);
    } catch {
      setAlertError('Network error — please try again.');
    } finally {
      setAlertSubmitting(false);
    }
  };

  const handleStyleChange = (patch: Partial<DrawingStyle>): void => {
    engineRef.current?.updateSelectedStyle(patch);
    setStyleValue((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  return (
    <>
      {!hideToolbar && (
        <Toolbar
          chartHeight={chartHeight}
          activeTool={activeTool}
          hasSelection={hasSelection}
          canAddAlert={canAddAlert}
          isPro={tier === 'PRO'}
          alertsOpen={alertsPanelOpen}
          onSelectTool={handleSelectTool}
          onDelete={handleDelete}
          onAddAlert={handleAddAlert}
          onEditStyle={openStyleEditor}
          onToggleAlerts={() => setAlertsPanelOpen((o) => !o)}
        />
      )}
      {alertsPanelOpen && (
        <AlertsPanel
          symbol={symbol}
          timeframe={timeframe}
          tier={tier}
          drawingCount={drawingCount}
          refreshKey={alertsRefreshKey}
          onClose={() => setAlertsPanelOpen(false)}
        />
      )}
      <StyleEditor
        open={styleOpen}
        onOpenChange={setStyleOpen}
        type={styleType}
        style={styleValue}
        onChange={handleStyleChange}
      />
      <AlertDialog
        open={alertOpen}
        onOpenChange={setAlertOpen}
        levels={alertLevels}
        submitting={alertSubmitting}
        error={alertError}
        onSubmit={(values) => {
          void handleAlertSubmit(values);
        }}
      />
    </>
  );
}
