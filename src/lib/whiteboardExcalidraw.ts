import { canConnect, connectorMidpoint, connectorVertices, isConnector, type Connection } from './whiteboardConnections';

export type WhiteboardElementType =
	| 'rectangle'
	| 'diamond'
	| 'ellipse'
	| 'arrow'
	| 'line'
	| 'draw'
	| 'text'
	| 'image';
export type WhiteboardStrokeStyle = 'solid' | 'dashed' | 'dotted';
export type WhiteboardArrowhead = 'none' | 'arrow' | 'triangle' | 'triangle-outline';

export type WhiteboardPoint = { x: number; y: number };

export type WhiteboardElement = {
	id: string;
	type: WhiteboardElementType;
	x: number;
	y: number;
	width: number;
	height: number;
	points?: WhiteboardPoint[];
	text?: string;
	imageData?: string;
	stroke: string;
	fill: string;
	strokeWidth: number;
	strokeStyle: WhiteboardStrokeStyle;
	opacity: number;
	fontSize: number;
	rotation?: number;
	startConnection?: Connection;
	endConnection?: Connection;
	startArrowhead: WhiteboardArrowhead;
	endArrowhead: WhiteboardArrowhead;
};

export type StoredWhiteboard = {
	version: 1;
	elements: WhiteboardElement[];
	view?: { panX: number; panY: number; zoom: number };
	preferences?: { grid?: boolean };
};

export type ExcalidrawBoundElement = {
	id: string;
	type: 'text' | 'arrow';
};

export type ExcalidrawBinding = {
	elementId: string;
	focus: number;
	gap: number;
	fixedPoint?: [number, number] | null;
};

export type ExcalidrawElement = {
	id: string;
	type: string;
	x: number;
	y: number;
	width: number;
	height: number;
	angle: number;
	strokeColor: string;
	backgroundColor: string;
	fillStyle: string;
	strokeWidth: number;
	strokeStyle: string;
	roughness: number;
	opacity: number;
	groupIds: string[];
	frameId: string | null;
	roundness: { type: number } | null;
	seed: number;
	version: number;
	versionNonce: number;
	isDeleted: boolean;
	boundElements: ExcalidrawBoundElement[] | null;
	updated: number;
	link: string | null;
	locked: boolean;
	// Linear / freedraw fields
	points?: [number, number][];
	lastCommittedPoint?: [number, number] | null;
	startBinding?: ExcalidrawBinding | null;
	endBinding?: ExcalidrawBinding | null;
	startArrowhead?: string | null;
	endArrowhead?: string | null;
	pressures?: number[];
	simulatePressure?: boolean;
	// Text fields
	text?: string;
	originalText?: string;
	fontSize?: number;
	fontFamily?: number;
	textAlign?: string;
	verticalAlign?: string;
	containerId?: string | null;
	autoResize?: boolean;
	lineHeight?: number;
	// Image fields
	fileId?: string | null;
	status?: string;
	scale?: [number, number];
	crop?: unknown | null;
};

export type ExcalidrawBinaryFile = {
	mimeType: string;
	id: string;
	dataURL: string;
	created: number;
	lastRetrieved?: number;
};

export type ExcalidrawFile = {
	type: 'excalidraw';
	version: number;
	source: string;
	elements: ExcalidrawElement[];
	appState: {
		gridModeEnabled?: boolean;
		viewBackgroundColor?: string;
		scrollX?: number;
		scrollY?: number;
		zoom?: { value: number } | number;
	};
	files: Record<string, ExcalidrawBinaryFile>;
};

export function isExcalidrawFile(value: unknown): value is ExcalidrawFile {
	if (!value || typeof value !== 'object') return false;
	const candidate = value as Partial<ExcalidrawFile>;
	return candidate.type === 'excalidraw' && Array.isArray(candidate.elements);
}

function hashSeed(input: string): number {
	let hash = 2166136261;
	for (let i = 0; i < input.length; i += 1) {
		hash ^= input.charCodeAt(i);
		hash = Math.imul(hash, 16777619);
	}
	return (hash >>> 0) % 2147483647 || 1;
}

function finiteNumber(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function estimateTextDimensions(text: string, fontSize: number): { width: number; height: number } {
	const lines = text.split('\n');
	const maxLineWidth = Math.max(
		20,
		...lines.map((line) => Math.max(1, line.length) * fontSize * 0.58)
	);
	return {
		width: Math.ceil(maxLineWidth + 2),
		height: Math.ceil(Math.max(1, lines.length) * fontSize * 1.25)
	};
}

function toExcalidrawArrowhead(head: WhiteboardArrowhead | undefined): string | null {
	switch (head) {
		case 'arrow':
			return 'arrow';
		case 'triangle':
			return 'triangle';
		case 'triangle-outline':
			return 'triangle_outline';
		default:
			return null;
	}
}

function fromExcalidrawArrowhead(head: unknown, fallback: WhiteboardArrowhead): WhiteboardArrowhead {
	if (head === null || head === 'none') return 'none';
	if (typeof head !== 'string') return fallback;
	switch (head) {
		case 'arrow':
		case 'crowfoot_one':
		case 'crowfoot_many':
		case 'crowfoot_one_or_many':
			return 'arrow';
		case 'triangle':
		case 'bar':
		case 'dot':
		case 'circle':
		case 'diamond':
			return 'triangle';
		case 'triangle_outline':
		case 'circle_outline':
		case 'diamond_outline':
			return 'triangle-outline';
		default:
			return fallback;
	}
}

function extractMimeType(dataURL: string): string {
	const match = /^data:([^;,]+)[;,]/.exec(dataURL);
	return match?.[1] || 'image/png';
}

function toExcalidrawBinding(connection: Connection | undefined): ExcalidrawBinding | null {
	if (!connection?.elementId) return null;
	const fixedPoint: [number, number] | null = connection.anchor
		? [
				clamp((connection.anchor.x + 1) / 2, 0, 1),
				clamp((connection.anchor.y + 1) / 2, 0, 1)
			]
		: null;
	return {
		elementId: connection.elementId,
		focus: 0,
		gap: 1,
		fixedPoint
	};
}

function fromExcalidrawBinding(
	binding: unknown,
	validTargets: Set<string>
): Connection | undefined {
	if (!binding || typeof binding !== 'object') return undefined;
	const candidate = binding as Partial<ExcalidrawBinding>;
	if (typeof candidate.elementId !== 'string' || !validTargets.has(candidate.elementId)) {
		return undefined;
	}
	if (
		Array.isArray(candidate.fixedPoint) &&
		candidate.fixedPoint.length >= 2 &&
		Number.isFinite(candidate.fixedPoint[0]) &&
		Number.isFinite(candidate.fixedPoint[1])
	) {
		const ax = clamp(candidate.fixedPoint[0] * 2 - 1, -1, 1);
		const ay = clamp(candidate.fixedPoint[1] * 2 - 1, -1, 1);
		if (Math.hypot(ax, ay) > 1e-8) {
			return { elementId: candidate.elementId, anchor: { x: ax, y: ay } };
		}
	}
	return { elementId: candidate.elementId };
}

function supportsEmbeddedTextType(type: string): boolean {
	return (
		type === 'rectangle' ||
		type === 'ellipse' ||
		type === 'diamond' ||
		type === 'arrow' ||
		type === 'line'
	);
}

function rotateRad(point: WhiteboardPoint, origin: WhiteboardPoint, radians: number): WhiteboardPoint {
	if (!radians) return point;
	const cos = Math.cos(radians);
	const sin = Math.sin(radians);
	const dx = point.x - origin.x;
	const dy = point.y - origin.y;
	return {
		x: origin.x + dx * cos - dy * sin,
		y: origin.y + dx * sin + dy * cos
	};
}

function normalizeStrokeStyle(style: unknown): WhiteboardStrokeStyle {
	if (style === 'dashed' || style === 'dotted') return style;
	return 'solid';
}

export function toExcalidraw(
	board: StoredWhiteboard,
	options: { backgroundColor?: string; updated?: number } = {}
): ExcalidrawFile {
	const updated = options.updated ?? Date.now();
	const files: Record<string, ExcalidrawBinaryFile> = {};
	const usedIds = new Set(board.elements.map((el) => el.id));
	const boundByTarget = new Map<string, ExcalidrawBoundElement[]>();

	const addBound = (targetId: string, bound: ExcalidrawBoundElement) => {
		const list = boundByTarget.get(targetId) ?? [];
		list.push(bound);
		boundByTarget.set(targetId, list);
	};

	const uniqueId = (base: string): string => {
		let candidate = base;
		let suffix = 1;
		while (usedIds.has(candidate)) {
			candidate = `${base}_${suffix}`;
			suffix += 1;
		}
		usedIds.add(candidate);
		return candidate;
	};

	// Pre-register arrow bindings so target shapes receive boundElements entries.
	const connectableIds = new Set(board.elements.filter((el) => canConnect(el)).map((el) => el.id));
	for (const el of board.elements) {
		if (el.type !== 'arrow') continue;
		if (el.startConnection?.elementId && connectableIds.has(el.startConnection.elementId)) {
			addBound(el.startConnection.elementId, { id: el.id, type: 'arrow' });
		}
		if (
			el.endConnection?.elementId &&
			connectableIds.has(el.endConnection.elementId) &&
			el.endConnection.elementId !== el.startConnection?.elementId
		) {
			addBound(el.endConnection.elementId, { id: el.id, type: 'arrow' });
		}
	}

	const excalidrawElements: ExcalidrawElement[] = [];

	const makeBase = (
		id: string,
		type: string,
		x: number,
		y: number,
		width: number,
		height: number,
		el: WhiteboardElement,
		overrides: Partial<ExcalidrawElement> = {}
	): ExcalidrawElement => ({
		id,
		type,
		x,
		y,
		width,
		height,
		angle: ((el.rotation ?? 0) * Math.PI) / 180,
		strokeColor: el.stroke || '#1b1b1f',
		backgroundColor: el.fill || 'transparent',
		fillStyle: 'solid',
		strokeWidth: el.strokeWidth || 2,
		strokeStyle: el.strokeStyle || 'solid',
		roughness: 0,
		opacity: clamp(el.opacity ?? 100, 0, 100),
		groupIds: [],
		frameId: null,
		roundness: null,
		seed: hashSeed(id),
		version: 1,
		versionNonce: hashSeed(`${id}:v1`),
		isDeleted: false,
		boundElements: null,
		updated,
		link: null,
		locked: false,
		...overrides
	});

	for (const el of board.elements) {
		const embeddedText = supportsEmbeddedTextType(el.type) && el.text ? el.text : '';
		const boundTextId = embeddedText ? uniqueId(`${el.id}_text`) : null;
		const elementBindings: ExcalidrawBoundElement[] = [
			...(boundByTarget.get(el.id) ?? []),
			...(boundTextId ? [{ id: boundTextId, type: 'text' as const }] : [])
		];
		const boundElements = elementBindings.length > 0 ? elementBindings : null;

		if (el.type === 'rectangle' || el.type === 'diamond' || el.type === 'ellipse') {
			const left = Math.min(el.x, el.x + el.width);
			const top = Math.min(el.y, el.y + el.height);
			const width = Math.abs(el.width);
			const height = Math.abs(el.height);
			excalidrawElements.push(
				makeBase(el.id, el.type, left, top, width, height, el, {
					roundness: el.type === 'rectangle' ? { type: 3 } : null,
					boundElements
				})
			);

			if (boundTextId && embeddedText) {
				const dims = estimateTextDimensions(embeddedText, el.fontSize || 24);
				excalidrawElements.push(
					makeBase(
						boundTextId,
						'text',
						left + (width - dims.width) / 2,
						top + (height - dims.height) / 2,
						dims.width,
						dims.height,
						el,
						{
							backgroundColor: 'transparent',
							boundElements: null,
							text: embeddedText,
							originalText: embeddedText,
							fontSize: el.fontSize || 24,
							fontFamily: 1,
							textAlign: 'center',
							verticalAlign: 'middle',
							containerId: el.id,
							autoResize: true,
							lineHeight: 1.25
						}
					)
				);
			}
		} else if (isConnector(el)) {
			// Bake rotation into world vertices so Excalidraw's bbox-center rotation doesn't shift endpoints.
			const vertices = connectorVertices(el);
			const start = vertices[0];
			const points: [number, number][] = vertices.map((v) => [v.x - start.x, v.y - start.y]);
			const xs = points.map((p) => p[0]);
			const ys = points.map((p) => p[1]);
			const width = Math.max(...xs) - Math.min(...xs);
			const height = Math.max(...ys) - Math.min(...ys);
			const hasBends = points.length > 2;

			excalidrawElements.push(
				makeBase(el.id, el.type, start.x, start.y, width, height, el, {
					angle: 0,
					roundness: hasBends ? { type: 2 } : null,
					boundElements,
					points,
					lastCommittedPoint: null,
					startBinding:
						el.type === 'arrow' &&
						el.startConnection?.elementId &&
						connectableIds.has(el.startConnection.elementId)
							? toExcalidrawBinding(el.startConnection)
							: null,
					endBinding:
						el.type === 'arrow' &&
						el.endConnection?.elementId &&
						connectableIds.has(el.endConnection.elementId)
							? toExcalidrawBinding(el.endConnection)
							: null,
					startArrowhead: el.type === 'arrow' ? toExcalidrawArrowhead(el.startArrowhead) : null,
					endArrowhead: el.type === 'arrow' ? toExcalidrawArrowhead(el.endArrowhead) : null
				})
			);

			if (boundTextId && embeddedText) {
				const midpoint = connectorMidpoint(el);
				const dims = estimateTextDimensions(embeddedText, el.fontSize || 24);
				excalidrawElements.push(
					makeBase(
						boundTextId,
						'text',
						midpoint.x - dims.width / 2,
						midpoint.y - dims.height / 2,
						dims.width,
						dims.height,
						el,
						{
							angle: 0,
							backgroundColor: 'transparent',
							boundElements: null,
							text: embeddedText,
							originalText: embeddedText,
							fontSize: el.fontSize || 24,
							fontFamily: 1,
							textAlign: 'center',
							verticalAlign: 'middle',
							containerId: el.id,
							autoResize: true,
							lineHeight: 1.25
						}
					)
				);
			}
		} else if (el.type === 'draw') {
			const rawPoints = el.points?.length ? el.points : [{ x: 0, y: 0 }];
			const originOffset = rawPoints[0];
			const x = el.x + originOffset.x;
			const y = el.y + originOffset.y;
			const points: [number, number][] = rawPoints.map((p) => [
				p.x - originOffset.x,
				p.y - originOffset.y
			]);
			const xs = points.map((p) => p[0]);
			const ys = points.map((p) => p[1]);
			const width = Math.max(1, Math.max(...xs) - Math.min(...xs));
			const height = Math.max(1, Math.max(...ys) - Math.min(...ys));

			excalidrawElements.push(
				makeBase(el.id, 'freedraw', x, y, width, height, el, {
					points,
					pressures: [],
					simulatePressure: true,
					lastCommittedPoint: null
				})
			);
		} else if (el.type === 'text') {
			const text = el.text ?? '';
			const fontSize = el.fontSize || 24;
			const dims = estimateTextDimensions(text, fontSize);
			const width = el.width > 0 ? el.width : dims.width;
			const height = el.height > 0 ? el.height : dims.height;

			excalidrawElements.push(
				makeBase(el.id, 'text', el.x, el.y, width, height, el, {
					backgroundColor: 'transparent',
					boundElements,
					text,
					originalText: text,
					fontSize,
					fontFamily: 1,
					textAlign: 'left',
					verticalAlign: 'top',
					containerId: null,
					autoResize: true,
					lineHeight: 1.25
				})
			);
		} else if (el.type === 'image' && el.imageData) {
			const left = Math.min(el.x, el.x + el.width);
			const top = Math.min(el.y, el.y + el.height);
			const width = Math.abs(el.width);
			const height = Math.abs(el.height);
			const fileId = `file_${el.id}`;
			files[fileId] = {
				mimeType: extractMimeType(el.imageData),
				id: fileId,
				dataURL: el.imageData,
				created: updated,
				lastRetrieved: updated
			};

			excalidrawElements.push(
				makeBase(el.id, 'image', left, top, width, height, el, {
					strokeColor: 'transparent',
					backgroundColor: 'transparent',
					boundElements,
					fileId,
					status: 'saved',
					scale: [1, 1],
					crop: null
				})
			);
		}
	}

	const zoom = finiteNumber(board.view?.zoom, 1) || 1;
	const panX = finiteNumber(board.view?.panX, 0);
	const panY = finiteNumber(board.view?.panY, 0);

	return {
		type: 'excalidraw',
		version: 2,
		source: 'https://cojudge.cloud',
		elements: excalidrawElements,
		appState: {
			gridModeEnabled: Boolean(board.preferences?.grid),
			viewBackgroundColor: options.backgroundColor ?? '#ffffff',
			scrollX: panX / zoom,
			scrollY: panY / zoom,
			zoom: { value: zoom }
		},
		files
	};
}

export function fromExcalidraw(doc: ExcalidrawFile): StoredWhiteboard {
	const rawElements = Array.isArray(doc.elements) ? doc.elements : [];
	const activeElements = rawElements.filter(
		(el): el is ExcalidrawElement => Boolean(el) && typeof el === 'object' && !el.isDeleted
	);

	// Identify which parent ids support embedded text so bound text elements can be merged back.
	const containerTypes = new Map<string, string>();
	const connectableIds = new Set<string>();
	for (const el of activeElements) {
		if (typeof el.id !== 'string' || !el.id) continue;
		if (supportsEmbeddedTextType(el.type)) {
			containerTypes.set(el.id, el.type);
		}
		if (
			el.type === 'rectangle' ||
			el.type === 'ellipse' ||
			el.type === 'diamond' ||
			el.type === 'text' ||
			el.type === 'image'
		) {
			connectableIds.add(el.id);
		}
	}

	const boundTextByContainer = new Map<string, { text: string; fontSize?: number }>();
	const mergedTextIds = new Set<string>();

	for (const el of activeElements) {
		if (el.type !== 'text' || !el.containerId) continue;
		if (!containerTypes.has(el.containerId)) continue;
		const textValue =
			typeof el.text === 'string'
				? el.text
				: typeof el.originalText === 'string'
					? el.originalText
					: '';
		if (!boundTextByContainer.has(el.containerId)) {
			boundTextByContainer.set(el.containerId, {
				text: textValue,
				fontSize: typeof el.fontSize === 'number' && Number.isFinite(el.fontSize) ? el.fontSize : undefined
			});
			mergedTextIds.add(el.id);
		}
	}

	const files = doc.files && typeof doc.files === 'object' ? doc.files : {};
	const resultElements: WhiteboardElement[] = [];

	for (const el of activeElements) {
		if (mergedTextIds.has(el.id)) continue;

		const id = typeof el.id === 'string' && el.id ? el.id : '';
		const x = finiteNumber(el.x, 0);
		const y = finiteNumber(el.y, 0);
		const width = finiteNumber(el.width, 0);
		const height = finiteNumber(el.height, 0);
		const angleRad = finiteNumber(el.angle, 0);
		const rotation = angleRad ? (angleRad * 180) / Math.PI : undefined;
		const stroke = typeof el.strokeColor === 'string' && el.strokeColor ? el.strokeColor : '#1b1b1f';
		const fill = typeof el.backgroundColor === 'string' && el.backgroundColor ? el.backgroundColor : 'transparent';
		const strokeWidth = clamp(finiteNumber(el.strokeWidth, 2), 1, 8);
		const strokeStyle = normalizeStrokeStyle(el.strokeStyle);
		const opacity = clamp(finiteNumber(el.opacity, 100), 10, 100);
		const boundText = boundTextByContainer.get(id);

		if (el.type === 'rectangle' || el.type === 'diamond' || el.type === 'ellipse') {
			resultElements.push({
				id,
				type: el.type,
				x,
				y,
				width,
				height,
				text: boundText?.text,
				stroke,
				fill,
				strokeWidth,
				strokeStyle,
				opacity,
				fontSize: Math.round(clamp(boundText?.fontSize ?? 24, 10, 96)),
				rotation,
				startArrowhead: 'none',
				endArrowhead: 'arrow'
			});
		} else if (el.type === 'arrow' || el.type === 'line') {
			const rawPts: [number, number][] =
				Array.isArray(el.points) && el.points.length >= 2
					? el.points.filter(
							(p): p is [number, number] =>
								Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])
						)
					: [
							[0, 0],
							[width, height]
						];
			if (rawPts.length < 2) continue;

			let worldVertices: WhiteboardPoint[] = rawPts.map(([px, py]) => ({ x: x + px, y: y + py }));
			if (angleRad) {
				const xs = worldVertices.map((v) => v.x);
				const ys = worldVertices.map((v) => v.y);
				const center = {
					x: (Math.min(...xs) + Math.max(...xs)) / 2,
					y: (Math.min(...ys) + Math.max(...ys)) / 2
				};
				worldVertices = worldVertices.map((v) => rotateRad(v, center, angleRad));
			}

			const start = worldVertices[0];
			const end = worldVertices[worldVertices.length - 1];
			const interior = worldVertices.slice(1, -1).map((v) => ({ x: v.x - start.x, y: v.y - start.y }));
			const isArrow = el.type === 'arrow';

			resultElements.push({
				id,
				type: el.type,
				x: start.x,
				y: start.y,
				width: end.x - start.x,
				height: end.y - start.y,
				points: interior.length > 0 ? interior : undefined,
				text: boundText?.text,
				stroke,
				fill: 'transparent',
				strokeWidth,
				strokeStyle,
				opacity,
				fontSize: Math.round(clamp(boundText?.fontSize ?? 24, 10, 96)),
				rotation: undefined,
				startArrowhead: isArrow ? fromExcalidrawArrowhead(el.startArrowhead, 'none') : 'none',
				endArrowhead: isArrow ? fromExcalidrawArrowhead(el.endArrowhead, 'arrow') : 'none',
				startConnection: isArrow ? fromExcalidrawBinding(el.startBinding, connectableIds) : undefined,
				endConnection: isArrow ? fromExcalidrawBinding(el.endBinding, connectableIds) : undefined
			});
		} else if (el.type === 'freedraw') {
			const rawPts = Array.isArray(el.points)
				? el.points
						.filter(
							(p): p is [number, number] =>
								Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])
						)
						.map(([px, py]) => ({ x: px, y: py }))
				: [];
			if (rawPts.length === 0) continue;
			const xs = rawPts.map((p) => p.x);
			const ys = rawPts.map((p) => p.y);
			resultElements.push({
				id,
				type: 'draw',
				x,
				y,
				width: Math.max(1, Math.max(...xs) - Math.min(...xs)),
				height: Math.max(1, Math.max(...ys) - Math.min(...ys)),
				points: rawPts,
				stroke,
				fill: 'transparent',
				strokeWidth,
				strokeStyle,
				opacity,
				fontSize: 24,
				rotation,
				startArrowhead: 'none',
				endArrowhead: 'arrow'
			});
		} else if (el.type === 'text') {
			const textValue =
				typeof el.text === 'string'
					? el.text
					: typeof el.originalText === 'string'
						? el.originalText
						: '';
			const fontSize = Math.round(clamp(finiteNumber(el.fontSize, 20), 10, 96));
			const dims = estimateTextDimensions(textValue, fontSize);
			resultElements.push({
				id,
				type: 'text',
				x,
				y,
				width: width > 0 ? width : dims.width,
				height: height > 0 ? height : dims.height,
				text: textValue,
				stroke,
				fill: 'transparent',
				strokeWidth,
				strokeStyle,
				opacity,
				fontSize,
				rotation,
				startArrowhead: 'none',
				endArrowhead: 'arrow'
			});
		} else if (el.type === 'image') {
			const fileEntry = typeof el.fileId === 'string' ? files[el.fileId] : undefined;
			if (!fileEntry || typeof fileEntry.dataURL !== 'string' || !fileEntry.dataURL) continue;
			resultElements.push({
				id,
				type: 'image',
				x,
				y,
				width,
				height,
				imageData: fileEntry.dataURL,
				stroke: '#1b1b1f',
				fill: 'transparent',
				strokeWidth: 2,
				strokeStyle: 'solid',
				opacity,
				fontSize: 24,
				rotation,
				startArrowhead: 'none',
				endArrowhead: 'arrow'
			});
		}
	}

	const appState = doc.appState && typeof doc.appState === 'object' ? doc.appState : undefined;
	const rawZoom =
		typeof appState?.zoom === 'number'
			? appState.zoom
			: typeof appState?.zoom === 'object' && appState.zoom !== null
				? appState.zoom.value
				: 1;
	const zoom = clamp(finiteNumber(rawZoom, 1), 0.1, 4);
	const panX = finiteNumber(appState?.scrollX, 0) * zoom;
	const panY = finiteNumber(appState?.scrollY, 0) * zoom;

	return {
		version: 1,
		elements: resultElements,
		view: { panX, panY, zoom },
		preferences:
			typeof appState?.gridModeEnabled === 'boolean'
				? { grid: appState.gridModeEnabled }
				: undefined
	};
}
