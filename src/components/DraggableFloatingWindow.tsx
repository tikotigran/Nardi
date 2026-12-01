import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  FloatingWindowPoint,
  clampWindowPosition,
  computeDefaultFloatingPosition,
  computeDraggedPosition,
} from '../services/floatingWindowLogic';

export interface DraggableHandleRenderProps {
  dragHandleProps: {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    'data-testid': string;
  };
  isDragging: boolean;
  isFloating: boolean;
  onDockBack?: () => void;
}

export interface DraggableFloatingWindowProps {
  isOpen: boolean;
  docked?: boolean;
  anchorRef?: React.RefObject<HTMLElement | null>;
  storageKey?: string;
  testId?: string;
  className?: string;
  children: (props: DraggableHandleRenderProps) => React.ReactNode;
}

function readStoredPosition(key?: string): FloatingWindowPoint | null {
  if (!key || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FloatingWindowPoint>;
    if (
      typeof parsed.x === 'number' &&
      Number.isFinite(parsed.x) &&
      typeof parsed.y === 'number' &&
      Number.isFinite(parsed.y)
    ) {
      return { x: parsed.x, y: parsed.y };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredPosition(key: string | undefined, pos: FloatingWindowPoint): void {
  if (!key || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(pos));
  } catch {
    // Ignore storage quota issues
  }
}

export const DraggableFloatingWindow: React.FC<DraggableFloatingWindowProps> = ({
  isOpen,
  docked = false,
  anchorRef,
  storageKey,
  testId = 'draggable-floating-window',
  className = '',
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isFloating, setIsFloating] = useState<boolean>(() => !docked);
  const [pos, setPos] = useState<FloatingWindowPoint | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const posRef = useRef<FloatingWindowPoint | null>(pos);
  posRef.current = pos;

  const isFloatingRef = useRef<boolean>(isFloating);
  isFloatingRef.current = isFloating;

  // Reset transient state when closed so reopening re-clamps cleanly to current viewport
  useEffect(() => {
    if (!isOpen) {
      setIsDragging(false);
      if (!docked) {
        setPos(null);
      }
      return;
    }
    if (!docked) {
      setIsFloating(true);
    }
  }, [docked, isOpen]);

  // Compute initial clamped position when floating opens without a position
  useLayoutEffect(() => {
    if (!isOpen || !isFloating) return;
    if (posRef.current !== null) return;

    const el = containerRef.current;
    const rect = el?.getBoundingClientRect();
    const width = rect && rect.width > 0 ? rect.width : 340;
    const height = rect && rect.height > 0 ? rect.height : 430;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const saved = readStoredPosition(storageKey);
    if (saved) {
      setPos(
        clampWindowPosition({
          x: saved.x,
          y: saved.y,
          width,
          height,
          viewportWidth: vw,
          viewportHeight: vh,
          margin: 8,
        })
      );
      return;
    }

    const anchorRect = anchorRef?.current?.getBoundingClientRect() ?? null;
    setPos(
      computeDefaultFloatingPosition({
        width,
        height,
        viewportWidth: vw,
        viewportHeight: vh,
        anchorRect,
        margin: 8,
      })
    );
  }, [anchorRef, isFloating, isOpen, storageKey]);

  // Keep floating window inside viewport if browser resizes
  useEffect(() => {
    if (!isOpen || !isFloating) return;
    const handleResize = () => {
      const current = posRef.current;
      const el = containerRef.current;
      if (!current || !el) return;
      const rect = el.getBoundingClientRect();
      setPos(
        clampWindowPosition({
          x: current.x,
          y: current.y,
          width: rect.width || 340,
          height: rect.height || 430,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          margin: 8,
        })
      );
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isFloating, isOpen]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const el = containerRef.current;
      if (!el) return;

      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const startPos: FloatingWindowPoint =
        isFloatingRef.current && posRef.current
          ? posRef.current
          : { x: rect.left, y: rect.top };
      const startPointer: FloatingWindowPoint = { x: e.clientX, y: e.clientY };
      const width = rect.width || 340;
      const height = rect.height || 430;
      let startedFloatingDrag = isFloatingRef.current;

      if (startedFloatingDrag) {
        setIsDragging(true);
      }

      const onMove = (moveEv: PointerEvent) => {
        const dx = moveEv.clientX - startPointer.x;
        const dy = moveEv.clientY - startPointer.y;
        if (!startedFloatingDrag && Math.hypot(dx, dy) < 4) {
          return;
        }
        if (!startedFloatingDrag) {
          startedFloatingDrag = true;
          setIsFloating(true);
          setIsDragging(true);
        }

        const nextPos = computeDraggedPosition({
          startPos,
          startPointer,
          currentPointer: { x: moveEv.clientX, y: moveEv.clientY },
          width,
          height,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          margin: 8,
        });
        posRef.current = nextPos;
        setPos(nextPos);
      };

      const onEnd = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        setIsDragging(false);
        if (startedFloatingDrag && posRef.current && !docked) {
          writeStoredPosition(storageKey, posRef.current);
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    },
    [docked, storageKey]
  );

  const handleDockBack = useCallback(() => {
    setIsDragging(false);
    setIsFloating(false);
    setPos(null);
  }, []);

  if (!isOpen) {
    return null;
  }

  const floatingStyle: React.CSSProperties | undefined =
    isFloating && pos
      ? {
          left: `${pos.x}px`,
          top: `${pos.y}px`,
        }
      : undefined;

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      data-floating={isFloating ? 'true' : 'false'}
      style={floatingStyle}
      className={
        isFloating
          ? `fixed z-50 w-[340px] max-w-[calc(100vw-1rem)] max-h-[calc(100dvh-1rem)] overflow-y-auto shadow-2xl ${
              pos ? '' : 'invisible'
            } ${className}`
          : className
      }
    >
      {children({
        dragHandleProps: {
          onPointerDown: handlePointerDown,
          'data-testid': 'admin-dice-drag-handle',
        },
        isDragging,
        isFloating,
        onDockBack: docked && isFloating ? handleDockBack : undefined,
      })}
    </div>
  );
};
