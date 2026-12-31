import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import Vditor from 'vditor';

// 扩展Window类型，添加find方法
declare global {
  interface Window {
    find(text: string, caseSensitive?: boolean, backward?: boolean, wrapAround?: boolean, wholeWord?: boolean, searchInFrames?: boolean, showDialog?: boolean): boolean;
  }
}

interface ReplaceDialogProps {
  isOpen: boolean;
  onClose: () => void;
  vditor: Vditor | null;
}

interface DialogPosition {
  x: number;
  y: number;
}

const DIALOG_MARGIN = 8;
const DIALOG_STORAGE_KEY = 'tmd:replace-dialog-position';
let memoryDialogPosition: DialogPosition | null = null;

function isValidDialogPosition(value: unknown): value is DialogPosition {
  if (!value || typeof value !== 'object') return false;
  const pos = value as { x?: unknown; y?: unknown };
  return typeof pos.x === 'number' && Number.isFinite(pos.x) && typeof pos.y === 'number' && Number.isFinite(pos.y);
}

function readStoredDialogPosition(): DialogPosition | null {
  try {
    const raw = window.localStorage.getItem(DIALOG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isValidDialogPosition(parsed)) {
        memoryDialogPosition = parsed;
        return parsed;
      }
    }
  } catch {
    // localStorage 不可用时退回模块级状态
  }
  return memoryDialogPosition;
}

function writeStoredDialogPosition(position: DialogPosition) {
  memoryDialogPosition = position;
  try {
    window.localStorage.setItem(DIALOG_STORAGE_KEY, JSON.stringify(position));
  } catch {
    // ignore
  }
}

function clampDialogPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
): DialogPosition {
  const maxX = Math.max(DIALOG_MARGIN, viewportWidth - width - DIALOG_MARGIN);
  const maxY = Math.max(DIALOG_MARGIN, viewportHeight - height - DIALOG_MARGIN);
  return {
    x: Math.min(Math.max(x, DIALOG_MARGIN), maxX),
    y: Math.min(Math.max(y, DIALOG_MARGIN), maxY),
  };
}

function getDefaultDialogPosition(width: number, height: number): DialogPosition {
  return clampDialogPosition((window.innerWidth - width) / 2, 80, width, height, window.innerWidth, window.innerHeight);
}

function applyDialogTransform(el: HTMLElement, position: DialogPosition) {
  el.style.transform = `translate3d(${position.x}px, ${position.y}px, 0)`;
}

function getInitialDialogPosition(): DialogPosition {
  if (typeof window === 'undefined') return { x: 0, y: 80 };
  const saved = readStoredDialogPosition();
  if (saved) return saved;
  const estimatedWidth = Math.min(360, window.innerWidth - DIALOG_MARGIN * 2);
  return {
    x: Math.max(DIALOG_MARGIN, (window.innerWidth - estimatedWidth) / 2),
    y: 80,
  };
}

/**
 * 查找替换弹窗组件
 * 
 * 功能：
 * - 查找：使用浏览器原生window.find()查找并高亮文本
 * - 替换：替换当前选中的文本
 * - 全部替换：替换所有匹配项
 * 
 * 使用浏览器原生查找功能，支持高亮和选中效果
 */
export const ReplaceDialog: React.FC<ReplaceDialogProps> = ({
  isOpen,
  onClose,
  vditor,
}) => {
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [matchCount, setMatchCount] = useState(0);
  const [currentMatch, setCurrentMatch] = useState(0);
  const findInputRef = useRef<HTMLInputElement>(null);
  // Vditor 4.0.0+ 的 SV 模式改为 <textarea>，无法用 DOM 节点高亮，改用 value 偏移记录匹配
  const svMatchesRef = useRef<Array<{ start: number; end: number }>>([]);
  const svCurrentIndexRef = useRef(0);
  // 弹窗拖动与位置持久化
  const [position, setPosition] = useState<DialogPosition>(getInitialDialogPosition);
  const dialogRef = useRef<HTMLDivElement>(null);
  const positionRef = useRef<DialogPosition>(position);
  const hasCustomPositionRef = useRef(false);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    width: number;
    height: number;
    viewportWidth: number;
    viewportHeight: number;
    lastClientX: number;
    lastClientY: number;
    pendingX: number;
    pendingY: number;
    rafId: number | null;
    previousUserSelect: string;
    focusTarget: HTMLElement | null;
    handleEl: HTMLElement | null;
  } | null>(null);

  const updatePosition = useCallback((next: DialogPosition) => {
    positionRef.current = next;
    setPosition(next);
    const el = dialogRef.current;
    if (el) applyDialogTransform(el, next);
  }, []);

  // 获取当前 SV 模式的 textarea（仅在 SV 模式下返回；IR/WYSIWYG 下不能误用隐藏的 textarea）
  const getSvTextarea = useCallback((): HTMLTextAreaElement | null => {
    if (vditor) {
      const internal = (vditor as any).vditor;
      if (!internal || internal.currentMode !== 'sv') return null;
      const el = internal?.sv?.element;
      return el instanceof HTMLTextAreaElement ? el : null;
    }
    const fallback = document.querySelector('textarea.vditor-sv.vditor-reset');
    return fallback instanceof HTMLTextAreaElement && fallback.offsetParent !== null ? fallback : null;
  }, [vditor]);

  // 获取当前 IR/WYSIWYG 模式的编辑区 DOM（按当前模式精确匹配，避免选到隐藏的旧模式节点）
  const getActiveEditorElement = useCallback((): HTMLElement | null => {
    if (vditor) {
      const internal = (vditor as any).vditor;
      if (internal?.currentMode === 'ir' && internal.ir?.element instanceof HTMLElement) {
        return internal.ir.element;
      }
      if (internal?.currentMode === 'wysiwyg' && internal.wysiwyg?.element instanceof HTMLElement) {
        return internal.wysiwyg.element;
      }
    }
    const selectors = [
      '.vditor-ir .vditor-reset',
      '.vditor-wysiwyg .vditor-reset',
      '.vditor-reset',
    ];
    for (const selector of selectors) {
      const el = document.querySelector(selector) as HTMLElement | null;
      if (el && el.tagName !== 'TEXTAREA' && el.offsetParent !== null) return el;
    }
    return null;
  }, [vditor]);

  // 弹窗打开时自动聚焦到查找输入框
  useEffect(() => {
    if (isOpen && findInputRef.current) {
      findInputRef.current.focus();
      findInputRef.current.select();
      // 重置状态
      setMatchCount(0);
      setCurrentMatch(0);
      svMatchesRef.current = [];
      svCurrentIndexRef.current = 0;
    }
  }, [isOpen]);

  // 首次打开居中（顶部），之后恢复上次拖动位置并夹回视口内
  useLayoutEffect(() => {
    if (!isOpen) return;
    const el = dialogRef.current;
    if (!el) return;
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const saved = readStoredDialogPosition();
    if (saved) {
      hasCustomPositionRef.current = true;
      const clamped = clampDialogPosition(saved.x, saved.y, width, height, window.innerWidth, window.innerHeight);
      updatePosition(clamped);
      if (clamped.x !== saved.x || clamped.y !== saved.y) {
        writeStoredDialogPosition(clamped);
      }
    } else {
      hasCustomPositionRef.current = false;
      updatePosition(getDefaultDialogPosition(width, height));
    }
  }, [isOpen, updatePosition]);

  // 窗口尺寸/缩放变化时重新夹紧弹窗位置
  useEffect(() => {
    if (!isOpen) return;
    const handleResize = () => {
      const el = dialogRef.current;
      if (!el) return;
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const activeDrag = dragStateRef.current;
      if (activeDrag) {
        if (activeDrag.rafId !== null) {
          cancelAnimationFrame(activeDrag.rafId);
          activeDrag.rafId = null;
        }
        activeDrag.width = width;
        activeDrag.height = height;
        activeDrag.viewportWidth = viewportWidth;
        activeDrag.viewportHeight = viewportHeight;
        const current = positionRef.current;
        const clamped = clampDialogPosition(current.x, current.y, width, height, viewportWidth, viewportHeight);
        activeDrag.originX = clamped.x - (activeDrag.lastClientX - activeDrag.startX);
        activeDrag.originY = clamped.y - (activeDrag.lastClientY - activeDrag.startY);
        activeDrag.pendingX = clamped.x;
        activeDrag.pendingY = clamped.y;
        updatePosition(clamped);
        writeStoredDialogPosition(clamped);
        return;
      }
      if (hasCustomPositionRef.current) {
        const current = positionRef.current || readStoredDialogPosition() || getDefaultDialogPosition(width, height);
        const clamped = clampDialogPosition(current.x, current.y, width, height, viewportWidth, viewportHeight);
        updatePosition(clamped);
        writeStoredDialogPosition(clamped);
      } else {
        updatePosition(getDefaultDialogPosition(width, height));
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isOpen, updatePosition]);

  // 拖动结束/组件卸载时清理 rAF、恢复 body 文本选择与拖动光标
  useEffect(() => {
    return () => {
      const drag = dragStateRef.current;
      if (drag) {
        if (drag.rafId !== null) cancelAnimationFrame(drag.rafId);
        document.body.style.userSelect = drag.previousUserSelect;
        drag.handleEl?.style.removeProperty('cursor');
        dragStateRef.current = null;
      }
    };
  }, []);

  const handleDragPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const target = e.target as HTMLElement | null;
    // 关闭按钮等交互元素保持原有行为，不触发拖动
    if (target?.closest('button, input, textarea, select, a')) return;
    const el = dialogRef.current;
    if (!el) return;

    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const origin = positionRef.current;
    const clampedOrigin = clampDialogPosition(origin.x, origin.y, width, height, viewportWidth, viewportHeight);
    positionRef.current = clampedOrigin;
    applyDialogTransform(el, clampedOrigin);
    hasCustomPositionRef.current = true;

    // 阻止默认的文本选择与焦点转移，避免查找输入框失焦
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const focusTarget = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    e.currentTarget.style.cursor = 'grabbing';
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: clampedOrigin.x,
      originY: clampedOrigin.y,
      width,
      height,
      viewportWidth,
      viewportHeight,
      lastClientX: e.clientX,
      lastClientY: e.clientY,
      pendingX: clampedOrigin.x,
      pendingY: clampedOrigin.y,
      rafId: null,
      previousUserSelect,
      focusTarget,
      handleEl: e.currentTarget,
    };
  }, []);

  const handleDragPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.preventDefault();
    drag.lastClientX = e.clientX;
    drag.lastClientY = e.clientY;
    const next = clampDialogPosition(
      drag.originX + (e.clientX - drag.startX),
      drag.originY + (e.clientY - drag.startY),
      drag.width,
      drag.height,
      drag.viewportWidth,
      drag.viewportHeight,
    );
    positionRef.current = next;
    drag.pendingX = next.x;
    drag.pendingY = next.y;
    if (drag.rafId !== null) return;
    drag.rafId = requestAnimationFrame(() => {
      if (dragStateRef.current !== drag) return;
      drag.rafId = null;
      const el = dialogRef.current;
      if (el) applyDialogTransform(el, { x: drag.pendingX, y: drag.pendingY });
    });
  }, []);

  const handleDragPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (drag.rafId !== null) {
      cancelAnimationFrame(drag.rafId);
      drag.rafId = null;
    }
    dragStateRef.current = null;
    const el = dialogRef.current;
    const finalPosition = positionRef.current;
    if (el) applyDialogTransform(el, finalPosition);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    drag.handleEl?.style.removeProperty('cursor');
    document.body.style.userSelect = drag.previousUserSelect;
    writeStoredDialogPosition(finalPosition);
    // 拖动结束才同步回 React state（视觉 transform 已是最新值，提交不会跳动）
    setPosition(finalPosition);
    // 拖动后恢复拖动前的焦点（通常是查找输入框）
    const focusTarget = drag.focusTarget;
    if (focusTarget && document.contains(focusTarget) && document.activeElement !== focusTarget) {
      focusTarget.focus({ preventScroll: true });
    }
  }, []);

  // 清除所有高亮
  const clearHighlights = useCallback(() => {
    const svTextarea = getSvTextarea();
    if (svTextarea) {
      svMatchesRef.current = [];
      svCurrentIndexRef.current = 0;
      if (svTextarea.selectionStart !== svTextarea.selectionEnd) {
        svTextarea.setSelectionRange(svTextarea.selectionEnd, svTextarea.selectionEnd);
      }
      return;
    }

    const editorElement = getActiveEditorElement();
    if (!editorElement) return;
    
    const highlights = editorElement.querySelectorAll('.find-highlight');
    highlights.forEach(el => {
      const parent = el.parentNode;
      if (parent) {
        parent.replaceChild(document.createTextNode(el.textContent || ''), el);
        parent.normalize();
      }
    });
    
    // 清除选区
    const selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
    }
  }, [getSvTextarea, getActiveEditorElement]);

  // ESC 键关闭弹窗
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        // 清除高亮
        clearHighlights();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen, onClose, clearHighlights]);

  // 辅助函数：转义正则表达式特殊字符
  const escapeRegExp = (string: string): string => {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  };

  // 在 SV textarea 的 value 中查找所有匹配偏移
  const findSvMatches = (content: string, keyword: string): Array<{ start: number; end: number }> => {
    const matches: Array<{ start: number; end: number }> = [];
    if (!keyword) return matches;
    const regex = new RegExp(escapeRegExp(keyword), 'gi');
    let match: RegExpExecArray | null;
    while ((match = regex.exec(content)) !== null) {
      matches.push({ start: match.index, end: match.index + match[0].length });
      if (match[0].length === 0) regex.lastIndex++;
    }
    return matches;
  };

  // 滚动 SV textarea 到指定偏移所在行（不抢走查找输入框焦点）
  const scrollSvToOffset = (textarea: HTMLTextAreaElement, offset: number) => {
    const lineIndex = textarea.value.slice(0, offset).split('\n').length - 1;
    const style = window.getComputedStyle(textarea);
    const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5 || 22;
    const paddingTop = parseFloat(style.paddingTop) || 0;
    const targetTop = lineIndex * lineHeight + paddingTop;
    const visibleHeight = textarea.clientHeight;
    if (targetTop < textarea.scrollTop || targetTop > textarea.scrollTop + visibleHeight - lineHeight * 2) {
      textarea.scrollTop = Math.max(0, targetTop - visibleHeight / 2);
    }
  };

  // 选中 SV textarea 中的当前匹配并滚动到可见位置
  const selectSvMatch = (textarea: HTMLTextAreaElement, start: number, end: number) => {
    textarea.setSelectionRange(start, end);
    scrollSvToOffset(textarea, start);
  };

  /**
   * 统计匹配数量
   */
  const countMatches = useCallback(() => {
    if (!findText || !vditor) return 0;

    const content = vditor.getValue();
    try {
      const regex = new RegExp(escapeRegExp(findText), 'gi');
      const matches = content.match(regex);
      return matches ? matches.length : 0;
    } catch (error) {
      console.error('查找失败:', error);
      return 0;
    }
  }, [findText, vditor]);

  /**
   * 查找功能 - DOM遍历+高亮方案
   */
  const handleFind = useCallback(() => {
    if (!findText || !vditor) return;

    const svTextarea = getSvTextarea();
    if (svTextarea) {
      clearHighlights();
      const matches = findSvMatches(svTextarea.value, findText);
      svMatchesRef.current = matches;
      svCurrentIndexRef.current = 0;
      setMatchCount(matches.length);
      setCurrentMatch(matches.length > 0 ? 1 : 0);
      if (matches.length === 0) {
        alert('未找到匹配项');
        return;
      }
      selectSvMatch(svTextarea, matches[0].start, matches[0].end);
      return;
    }

    // 获取当前模式对应的编辑器元素
    const editorElement = getActiveEditorElement();
    if (!editorElement) {
      alert('无法找到编辑区域');
      return;
    }

    // 清除之前的高亮
    clearHighlights();

    // 查找并高亮所有匹配
    const matches: {node: Text, start: number, end: number}[] = [];
    const walker = document.createTreeWalker(editorElement, NodeFilter.SHOW_TEXT, null);
    
    let node;
    while (node = walker.nextNode() as Text) {
      const text = node.textContent || '';
      const regex = new RegExp(escapeRegExp(findText), 'gi');
      let match;
      while ((match = regex.exec(text)) !== null) {
        matches.push({
          node,
          start: match.index,
          end: match.index + match[0].length
        });
      }
    }

    setMatchCount(matches.length);
    setCurrentMatch(matches.length > 0 ? 1 : 0);

    if (matches.length === 0) {
      alert('未找到匹配项');
      return;
    }

    // 高亮所有匹配（从后往前，避免索引变化）
    for (let i = matches.length - 1; i >= 0; i--) {
      const match = matches[i];
      const range = document.createRange();
      range.setStart(match.node, match.start);
      range.setEnd(match.node, match.end);
      
      const span = document.createElement('span');
      span.className = 'find-highlight';
      span.style.backgroundColor = '#ffeb3b';
      span.style.color = '#000';
      span.style.borderRadius = '2px';
      span.dataset.matchIndex = String(i + 1);
      
      range.surroundContents(span);
    }

    // 滚动到第一个匹配
    const firstHighlight = editorElement.querySelector('.find-highlight') as HTMLElement;
    if (firstHighlight) {
      firstHighlight.scrollIntoView({ behavior: 'smooth', block: 'center' });
      firstHighlight.style.backgroundColor = '#ff9800'; // 当前匹配用不同颜色
    }
  }, [findText, vditor, clearHighlights, getSvTextarea, getActiveEditorElement]);

  /**
   * 查找下一个 - 滚动到下一个高亮
   */
  const handleFindNext = useCallback(() => {
    if (!findText || matchCount === 0) return;

    const svTextarea = getSvTextarea();
    if (svTextarea) {
      const matches = svMatchesRef.current;
      if (matches.length === 0) {
        handleFind();
        return;
      }
      const nextIndex = (svCurrentIndexRef.current + 1) % matches.length;
      svCurrentIndexRef.current = nextIndex;
      setCurrentMatch(nextIndex + 1);
      selectSvMatch(svTextarea, matches[nextIndex].start, matches[nextIndex].end);
      return;
    }

    // 获取当前模式对应的编辑器元素
    const editorElement = getActiveEditorElement();
    if (!editorElement) return;

    // 重置所有高亮颜色
    const highlights = editorElement.querySelectorAll('.find-highlight');
    highlights.forEach(el => {
      (el as HTMLElement).style.backgroundColor = '#ffeb3b';
    });

    // 更新计数
    const nextIndex = currentMatch >= matchCount ? 1 : currentMatch + 1;
    setCurrentMatch(nextIndex);

    // 找到并滚动到下一个匹配
    const nextHighlight = editorElement.querySelector(`.find-highlight[data-match-index="${nextIndex}"]`) as HTMLElement;
    if (nextHighlight) {
      nextHighlight.scrollIntoView({ behavior: 'smooth', block: 'center' });
      nextHighlight.style.backgroundColor = '#ff9800'; // 当前匹配用不同颜色
    }
  }, [findText, matchCount, currentMatch, getSvTextarea, getActiveEditorElement, handleFind]);

  /**
   * 查找上一个
   */
  const handleFindPrev = useCallback(() => {
    if (!findText) return;

    const svTextarea = getSvTextarea();
    if (svTextarea) {
      const matches = svMatchesRef.current;
      if (matches.length === 0) {
        handleFind();
        return;
      }
      const prevIndex = (svCurrentIndexRef.current - 1 + matches.length) % matches.length;
      svCurrentIndexRef.current = prevIndex;
      setCurrentMatch(prevIndex + 1);
      selectSvMatch(svTextarea, matches[prevIndex].start, matches[prevIndex].end);
      return;
    }

    if (matchCount === 0) {
      handleFind();
      return;
    }

    const editorElement = getActiveEditorElement();
    if (!editorElement) return;

    const highlights = editorElement.querySelectorAll('.find-highlight');
    highlights.forEach(el => {
      (el as HTMLElement).style.backgroundColor = '#ffeb3b';
    });

    const prevIndex = currentMatch <= 1 ? matchCount : currentMatch - 1;
    setCurrentMatch(prevIndex);

    const prevHighlight = editorElement.querySelector(`.find-highlight[data-match-index="${prevIndex}"]`) as HTMLElement;
    if (prevHighlight) {
      prevHighlight.scrollIntoView({ behavior: 'smooth', block: 'center' });
      prevHighlight.style.backgroundColor = '#ff9800';
    }
  }, [findText, matchCount, currentMatch, getSvTextarea, getActiveEditorElement, handleFind]);

  /**
   * 替换功能 - 替换当前高亮的文本，然后查找下一个
   */
  const handleReplace = useCallback(() => {
    if (!findText || !vditor) return;

    const svTextarea = getSvTextarea();
    if (svTextarea) {
      const matches = svMatchesRef.current;
      if (matches.length === 0) {
        handleFind();
        return;
      }
      let currentIndex = svCurrentIndexRef.current;
      if (currentIndex < 0 || currentIndex >= matches.length) currentIndex = 0;
      const target = matches[currentIndex];
      // 文本可能已被外部编辑，校验后失效则重新查找
      if (svTextarea.value.slice(target.start, target.end).toLowerCase() !== findText.toLowerCase()) {
        handleFind();
        return;
      }
      svTextarea.setRangeText(replaceText, target.start, target.end, 'end');
      // 派发 input 事件，触发 Vditor SV 的 processAfterRender（预览、store 同步、撤销栈）
      svTextarea.dispatchEvent(new Event('input', { bubbles: true }));

      const newMatches = findSvMatches(svTextarea.value, findText);
      svMatchesRef.current = newMatches;
      setMatchCount(newMatches.length);
      if (newMatches.length > 0) {
        const replacedEnd = target.start + replaceText.length;
        let nextIndex = newMatches.findIndex(m => m.start >= replacedEnd);
        if (nextIndex === -1) nextIndex = 0;
        svCurrentIndexRef.current = nextIndex;
        setCurrentMatch(nextIndex + 1);
        selectSvMatch(svTextarea, newMatches[nextIndex].start, newMatches[nextIndex].end);
      } else {
        svCurrentIndexRef.current = 0;
        setCurrentMatch(0);
      }
      return;
    }

    // 获取当前模式对应的编辑器元素
    const editorElement = getActiveEditorElement();
    if (!editorElement) return;

    // 找到当前匹配的高亮（优先按索引，兼容旧的内联颜色匹配）
    const currentHighlight = editorElement.querySelector(`.find-highlight[data-match-index="${currentMatch}"]`) as HTMLElement ||
                            editorElement.querySelector('.find-highlight[style*="rgb(255, 152, 0)"]') as HTMLElement ||
                            editorElement.querySelector('.find-highlight[style*="#ff9800"]') as HTMLElement;
    
    if (currentHighlight) {
      // 创建range选中当前高亮的文本
      const range = document.createRange();
      range.selectNodeContents(currentHighlight);
      
      const selection = window.getSelection();
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(range);
        
        // 使用execCommand替换（触发原生 input 事件，Vditor 会同步 store 与撤销栈）
        document.execCommand('insertText', false, replaceText);
        
        // 更新匹配数量
        const newCount = matchCount - 1;
        setMatchCount(newCount);
        
        if (newCount > 0) {
          // 重新查找以更新高亮
          setTimeout(() => {
            handleFind();
          }, 50);
        } else {
          setCurrentMatch(0);
        }
      }
    } else {
      // 如果没有当前高亮，先查找
      handleFind();
    }
  }, [findText, replaceText, vditor, matchCount, currentMatch, handleFind, getSvTextarea, getActiveEditorElement]);

  /**
   * 全部替换
   */
  const handleReplaceAll = useCallback(() => {
    if (!findText || !vditor) return;

    const svTextarea = getSvTextarea();
    if (svTextarea) {
      try {
        const regex = new RegExp(escapeRegExp(findText), 'gi');
        const matches = svTextarea.value.match(regex);
        const count = matches ? matches.length : 0;
        if (count === 0) {
          alert('未找到匹配项');
          return;
        }
        const newContent = svTextarea.value.replace(regex, () => replaceText);
        svTextarea.value = newContent;
        svTextarea.setSelectionRange(newContent.length, newContent.length);
        // 派发 input 事件，触发 Vditor SV 的 processAfterRender（预览、store 同步、撤销栈）
        svTextarea.dispatchEvent(new Event('input', { bubbles: true }));
        svMatchesRef.current = [];
        svCurrentIndexRef.current = 0;
        setMatchCount(0);
        setCurrentMatch(0);
        alert(`已替换 ${count} 处`);
      } catch (error) {
        console.error('全部替换失败:', error);
      }
      return;
    }

    const content = vditor.getValue();
    try {
      const regex = new RegExp(escapeRegExp(findText), 'gi');
      const matches = content.match(regex);
      const count = matches ? matches.length : 0;

      if (count > 0) {
        // 执行全部替换（按字面量替换，避免 $& 等替换模式被解释）
        const newContent = content.replace(regex, () => replaceText);
        vditor.setValue(newContent);
        // Vditor 的 setValue 不会触发 options.input，这里主动同步外部 store 与字数统计
        try {
          const internal = (vditor as any).vditor;
          if (typeof internal?.options?.input === 'function') {
            internal.options.input(vditor.getValue());
          }
        } catch (error) {
          console.warn('同步替换结果失败:', error);
        }
        
        // 提示替换数量
        alert(`已替换 ${count} 处`);
        
        // 重置状态
        setMatchCount(0);
        setCurrentMatch(0);
      } else {
        alert('未找到匹配项');
      }
    } catch (error) {
      console.error('全部替换失败:', error);
    }
  }, [findText, replaceText, vditor, getSvTextarea]);

  // 输入框回车触发查找下一个，Shift+Enter 查找上一个
  const handleFindKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) {
        handleFindPrev();
      } else if (matchCount > 0) {
        handleFindNext();
      } else {
        handleFind();
      }
    }
  };

  // 阻止事件冒泡
  const stopPropagation = (e: React.KeyboardEvent | React.MouseEvent) => {
    e.stopPropagation();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50">
      {/* 遮罩层 */}
      <div 
        className="absolute inset-0"
        onClick={() => { clearHighlights(); onClose(); }}
      />
      
      {/* 弹窗内容 */}
      <div 
        ref={dialogRef}
        className="absolute z-10 bg-[var(--editor-bg)] border border-[var(--editor-border)] rounded-lg shadow-xl p-5 w-[360px] max-w-[calc(100vw-16px)] max-h-[calc(100vh-16px)] overflow-y-auto"
        style={{
          left: 0,
          top: 0,
          transform: `translate3d(${position.x}px, ${position.y}px, 0)`,
          willChange: 'transform',
        }}
        onClick={stopPropagation}
        onKeyDown={stopPropagation}
        onKeyUp={stopPropagation}
        onKeyPress={stopPropagation}
      >
        {/* 标题栏（拖动区域） */}
        <div
          className="flex items-center justify-between mb-4 select-none cursor-grab"
          style={{ touchAction: 'none' }}
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={handleDragPointerUp}
          onPointerCancel={handleDragPointerUp}
        >
          <h3 className="text-base font-medium text-[var(--editor-text)]">查找和替换</h3>
          <button
            onClick={() => { clearHighlights(); onClose(); }}
            className="p-1 rounded hover:bg-[var(--editor-code-bg)] text-[var(--editor-text-secondary)] hover:text-[var(--editor-text)] transition-colors"
          >
            <svg 
              xmlns="http://www.w3.org/2000/svg" 
              width="16" 
              height="16" 
              viewBox="0 0 24 24" 
              fill="none" 
              stroke="currentColor" 
              strokeWidth="2" 
              strokeLinecap="round" 
              strokeLinejoin="round"
            >
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        
        {/* 内容区域 */}
        <div className="space-y-4">
          {/* 查找输入框 */}
          <div>
            <label className="block text-sm mb-1.5 text-[var(--editor-text)]">
              查找内容：
            </label>
            <input
              ref={findInputRef}
              type="text"
              value={findText}
              onChange={(e) => {
                setFindText(e.target.value);
                setMatchCount(0);
                setCurrentMatch(0);
                svMatchesRef.current = [];
                svCurrentIndexRef.current = 0;
              }}
              onKeyDown={handleFindKeyDown}
              className="w-full px-3 py-2 bg-[var(--editor-bg)] border border-[var(--editor-border)] rounded-md text-sm text-[var(--editor-text)] placeholder-[var(--editor-text-secondary)] focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all"
              placeholder="输入要查找的内容"
            />
            {/* 匹配数量提示 */}
            {matchCount > 0 && (
              <div className="text-xs text-[var(--editor-text-secondary)] mt-1.5 px-1">
                找到 <span className="font-medium text-blue-500">{matchCount}</span> 个匹配项
              </div>
            )}
          </div>
          
          {/* 替换输入框 */}
          <div>
            <label className="block text-sm mb-1.5 text-[var(--editor-text)]">
              替换为：
            </label>
            <input
              type="text"
              value={replaceText}
              onChange={(e) => setReplaceText(e.target.value)}
              onKeyDown={stopPropagation}
              className="w-full px-3 py-2 bg-[var(--editor-bg)] border border-[var(--editor-border)] rounded-md text-sm text-[var(--editor-text)] placeholder-[var(--editor-text-secondary)] focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all"
              placeholder="输入替换内容（可为空）"
            />
          </div>
          
          {/* 按钮组 */}
          <div className="grid grid-cols-2 gap-2 pt-2">
            {/* 查找 / 查找下一个按钮 */}
            <button
              onClick={matchCount > 0 ? handleFindNext : handleFind}
              disabled={!findText}
              className="px-3 py-2 bg-[var(--editor-code-bg)] text-[var(--editor-text)] border border-[var(--editor-border)] rounded-md text-sm font-medium hover:bg-[var(--editor-surface)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {matchCount > 0 ? '查找下一个' : '查找'}
            </button>
            
            <button
              onClick={handleFindPrev}
              disabled={!findText}
              className="px-3 py-2 bg-[var(--editor-code-bg)] text-[var(--editor-text)] border border-[var(--editor-border)] rounded-md text-sm font-medium hover:bg-[var(--editor-surface)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              查找上一个
            </button>
            
            <button
              onClick={handleReplace}
              disabled={!findText}
              className="px-3 py-2 bg-[var(--editor-code-bg)] text-[var(--editor-text)] border border-[var(--editor-border)] rounded-md text-sm font-medium hover:bg-[var(--editor-surface)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              替换
            </button>
            
            <button
              onClick={handleReplaceAll}
              disabled={!findText}
              className="px-3 py-2 bg-[var(--accent-500)] text-white rounded-md text-sm font-medium hover:bg-[var(--accent-600)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              全部替换
            </button>
          </div>
        </div>
        
        {/* 快捷键提示 */}
        <div className="mt-4 pt-3 border-t border-[var(--editor-border)] text-xs text-[var(--editor-text-secondary)]">
          <div className="flex items-center gap-4">
            <span>
              <kbd className="px-1.5 py-0.5 bg-[var(--editor-code-bg)] border border-[var(--editor-border)] rounded text-[10px]">Enter</kbd> 查找下一个
            </span>
            <span>
              <kbd className="px-1.5 py-0.5 bg-[var(--editor-code-bg)] border border-[var(--editor-border)] rounded text-[10px]">Shift+Enter</kbd> 查找上一个
            </span>
            <span>
              <kbd className="px-1.5 py-0.5 bg-[var(--editor-code-bg)] border border-[var(--editor-border)] rounded text-[10px]">Esc</kbd> 关闭
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ReplaceDialog;
