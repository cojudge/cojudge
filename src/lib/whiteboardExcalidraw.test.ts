import { describe, expect, it } from 'vitest';
import {
	fromExcalidraw,
	isExcalidrawFile,
	toExcalidraw,
	type ExcalidrawFile,
	type StoredWhiteboard,
	type WhiteboardElement
} from './whiteboardExcalidraw';

const baseStyle = {
	stroke: '#1b1b1f',
	fill: 'transparent',
	strokeWidth: 2,
	strokeStyle: 'solid' as const,
	opacity: 100,
	fontSize: 24,
	startArrowhead: 'none' as const,
	endArrowhead: 'arrow' as const
};

describe('whiteboardExcalidraw', () => {
	it('detects Excalidraw files vs legacy Cojudge JSON', () => {
		expect(isExcalidrawFile({ type: 'excalidraw', version: 2, elements: [] })).toBe(true);
		expect(isExcalidrawFile({ version: 1, elements: [] })).toBe(false);
		expect(isExcalidrawFile(null)).toBe(false);
		expect(isExcalidrawFile({ type: 'excalidraw' })).toBe(false);
	});

	it('round-trips all 8 element types, embedded labels, connections, bends, images, and viewport', () => {
		const sampleImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
		const elements: WhiteboardElement[] = [
			{
				...baseStyle,
				id: 'rect-1',
				type: 'rectangle',
				x: 100,
				y: 50,
				width: 160,
				height: 80,
				fill: '#a5d8ff',
				stroke: '#1971c2',
				strokeStyle: 'dashed',
				text: 'Start Node',
				fontSize: 20,
				rotation: 15
			},
			{
				...baseStyle,
				id: 'diam-1',
				type: 'diamond',
				x: 400,
				y: 50,
				width: 120,
				height: 120,
				fill: '#ffec99',
				text: 'Check?'
			},
			{
				...baseStyle,
				id: 'ell-1',
				type: 'ellipse',
				x: 400,
				y: 260,
				width: 140,
				height: 70,
				fill: '#d3f9d8',
				opacity: 80
			},
			{
				...baseStyle,
				id: 'arrow-1',
				type: 'arrow',
				x: 260,
				y: 90,
				width: 140,
				height: 20,
				points: [{ x: 70, y: -30 }],
				text: 'yes',
				fontSize: 18,
				startArrowhead: 'triangle-outline',
				endArrowhead: 'triangle',
				startConnection: { elementId: 'rect-1', anchor: { x: 1, y: 0 } },
				endConnection: { elementId: 'diam-1', anchor: { x: -1, y: 0 } }
			},
			{
				...baseStyle,
				id: 'line-1',
				type: 'line',
				x: 10,
				y: 20,
				width: 100,
				height: 50,
				points: [{ x: 40, y: 60 }],
				strokeStyle: 'dotted',
				text: 'divider',
				startArrowhead: 'none',
				endArrowhead: 'none'
			},
			{
				...baseStyle,
				id: 'draw-1',
				type: 'draw',
				x: 50,
				y: 300,
				width: 40,
				height: 30,
				points: [
					{ x: 0, y: 0 },
					{ x: 20, y: 15 },
					{ x: 40, y: 30 }
				],
				stroke: '#e03131',
				strokeWidth: 4
			},
			{
				...baseStyle,
				id: 'text-1',
				type: 'text',
				x: 120,
				y: 220,
				width: 180,
				height: 40,
				text: 'Standalone\nNote',
				fontSize: 28,
				stroke: '#7048e8'
			},
			{
				...baseStyle,
				id: 'img-1',
				type: 'image',
				x: 600,
				y: 100,
				width: 200,
				height: 150,
				imageData: sampleImage,
				opacity: 90
			}
		];

		const board: StoredWhiteboard = {
			version: 1,
			elements,
			view: { panX: 150, panY: -75, zoom: 1.5 },
			preferences: { grid: true }
		};

		const exported = toExcalidraw(board, { backgroundColor: '#ffffff', updated: 1700000000000 });
		expect(exported.type).toBe('excalidraw');
		expect(exported.version).toBe(2);
		expect(exported.appState).toEqual({
			gridModeEnabled: true,
			viewBackgroundColor: '#ffffff',
			scrollX: 100,
			scrollY: -50,
			zoom: { value: 1.5 }
		});

		// Image stored in files map
		expect(Object.keys(exported.files)).toEqual(['file_img-1']);
		expect(exported.files['file_img-1'].mimeType).toBe('image/png');
		expect(exported.files['file_img-1'].dataURL).toBe(sampleImage);

		// Embedded labels become bound text elements
		const rectEx = exported.elements.find((e) => e.id === 'rect-1')!;
		expect(rectEx.boundElements).toEqual([
			{ id: 'arrow-1', type: 'arrow' },
			{ id: 'rect-1_text', type: 'text' }
		]);
		const rectTextEx = exported.elements.find((e) => e.id === 'rect-1_text')!;
		expect(rectTextEx.type).toBe('text');
		expect(rectTextEx.containerId).toBe('rect-1');
		expect(rectTextEx.text).toBe('Start Node');

		// Arrowhead & binding conversion
		const arrowEx = exported.elements.find((e) => e.id === 'arrow-1')!;
		expect(arrowEx.startArrowhead).toBe('triangle_outline');
		expect(arrowEx.endArrowhead).toBe('triangle');
		expect(arrowEx.points).toEqual([
			[0, 0],
			[70, -30],
			[140, 20]
		]);
		expect(arrowEx.startBinding?.fixedPoint).toEqual([1, 0.5]);
		expect(arrowEx.endBinding?.fixedPoint).toEqual([0, 0.5]);

		// Round-trip back to Cojudge
		const imported = fromExcalidraw(exported);
		expect(imported.view).toEqual({ panX: 150, panY: -75, zoom: 1.5 });
		expect(imported.preferences).toEqual({ grid: true });
		expect(imported.elements).toHaveLength(8);

		const byId = new Map(imported.elements.map((e) => [e.id, e]));
		expect(byId.get('rect-1')).toMatchObject({
			type: 'rectangle',
			x: 100,
			y: 50,
			width: 160,
			height: 80,
			text: 'Start Node',
			fontSize: 20,
			strokeStyle: 'dashed',
			fill: '#a5d8ff'
		});
		expect(byId.get('rect-1')!.rotation).toBeCloseTo(15);

		expect(byId.get('diam-1')).toMatchObject({ type: 'diamond', text: 'Check?' });
		expect(byId.get('ell-1')).toMatchObject({ type: 'ellipse', opacity: 80 });
		expect(byId.get('arrow-1')).toMatchObject({
			type: 'arrow',
			x: 260,
			y: 90,
			width: 140,
			height: 20,
			points: [{ x: 70, y: -30 }],
			text: 'yes',
			fontSize: 18,
			startArrowhead: 'triangle-outline',
			endArrowhead: 'triangle',
			startConnection: { elementId: 'rect-1', anchor: { x: 1, y: 0 } },
			endConnection: { elementId: 'diam-1', anchor: { x: -1, y: 0 } }
		});
		expect(byId.get('line-1')).toMatchObject({
			type: 'line',
			points: [{ x: 40, y: 60 }],
			strokeStyle: 'dotted',
			text: 'divider'
		});
		expect(byId.get('draw-1')).toMatchObject({
			type: 'draw',
			x: 50,
			y: 300,
			points: [
				{ x: 0, y: 0 },
				{ x: 20, y: 15 },
				{ x: 40, y: 30 }
			]
		});
		expect(byId.get('text-1')).toMatchObject({
			type: 'text',
			text: 'Standalone\nNote',
			fontSize: 28,
			stroke: '#7048e8'
		});
		expect(byId.get('img-1')).toMatchObject({
			type: 'image',
			x: 600,
			y: 100,
			width: 200,
			height: 150,
			imageData: sampleImage,
			opacity: 90
		});
	});

	it('normalizes negative-dimension shapes on export', () => {
		const board: StoredWhiteboard = {
			version: 1,
			elements: [
				{
					...baseStyle,
					id: 'neg-rect',
					type: 'rectangle',
					x: 200,
					y: 150,
					width: -80,
					height: -50
				}
			]
		};
		const exported = toExcalidraw(board);
		expect(exported.elements[0]).toMatchObject({
			x: 120,
			y: 100,
			width: 80,
			height: 50
		});
	});

	it('handles third-party Excalidraw quirks: deleted items, unsupported types, extra arrowheads, orphaned bound text', () => {
		const doc: ExcalidrawFile = {
			type: 'excalidraw',
			version: 2,
			source: 'https://excalidraw.com',
			elements: [
				{
					id: 'deleted-rect',
					type: 'rectangle',
					x: 0,
					y: 0,
					width: 50,
					height: 50,
					angle: 0,
					strokeColor: '#000',
					backgroundColor: 'transparent',
					fillStyle: 'hachure',
					strokeWidth: 2,
					strokeStyle: 'solid',
					roughness: 1,
					opacity: 100,
					groupIds: [],
					frameId: null,
					roundness: null,
					seed: 1,
					version: 1,
					versionNonce: 1,
					isDeleted: true,
					boundElements: null,
					updated: 1,
					link: null,
					locked: false
				},
				{
					id: 'frame-1',
					type: 'frame',
					x: 0,
					y: 0,
					width: 500,
					height: 500,
					angle: 0,
					strokeColor: '#000',
					backgroundColor: 'transparent',
					fillStyle: 'solid',
					strokeWidth: 1,
					strokeStyle: 'solid',
					roughness: 0,
					opacity: 100,
					groupIds: [],
					frameId: null,
					roundness: null,
					seed: 2,
					version: 1,
					versionNonce: 2,
					isDeleted: false,
					boundElements: null,
					updated: 1,
					link: null,
					locked: false
				},
				{
					id: 'orphan-text',
					type: 'text',
					x: 10,
					y: 20,
					width: 100,
					height: 30,
					angle: 0,
					strokeColor: '#1e1e1e',
					backgroundColor: 'transparent',
					fillStyle: 'solid',
					strokeWidth: 2,
					strokeStyle: 'solid',
					roughness: 0,
					opacity: 100,
					groupIds: [],
					frameId: null,
					roundness: null,
					seed: 3,
					version: 1,
					versionNonce: 3,
					isDeleted: false,
					boundElements: null,
					updated: 1,
					link: null,
					locked: false,
					text: 'Keep me',
					originalText: 'Keep me',
					fontSize: 20,
					containerId: 'frame-1'
				},
				{
					id: 'third-party-arrow',
					type: 'arrow',
					x: 100,
					y: 100,
					width: 100,
					height: 0,
					angle: Math.PI / 2,
					strokeColor: '#1e1e1e',
					backgroundColor: 'transparent',
					fillStyle: 'solid',
					strokeWidth: 2,
					strokeStyle: 'solid',
					roughness: 1,
					opacity: 100,
					groupIds: [],
					frameId: null,
					roundness: null,
					seed: 4,
					version: 1,
					versionNonce: 4,
					isDeleted: false,
					boundElements: null,
					updated: 1,
					link: null,
					locked: false,
					points: [
						[0, 0],
						[100, 0]
					],
					startArrowhead: 'circle_outline',
					endArrowhead: 'bar'
				}
			],
			appState: {
				zoom: 2,
				scrollX: 25,
				scrollY: -10
			},
			files: {}
		};

		const imported = fromExcalidraw(doc);
		expect(imported.view).toEqual({ panX: 50, panY: -20, zoom: 2 });
		expect(imported.elements).toHaveLength(2);
		expect(imported.elements[0]).toMatchObject({
			id: 'orphan-text',
			type: 'text',
			text: 'Keep me'
		});
		const arrow = imported.elements[1];
		expect(arrow.id).toBe('third-party-arrow');
		expect(arrow.startArrowhead).toBe('triangle-outline');
		expect(arrow.endArrowhead).toBe('triangle');
		// 90 deg rotation of (100,100)->(200,100) around midpoint (150,100) yields (150,50)->(150,150)
		expect(arrow.x).toBeCloseTo(150);
		expect(arrow.y).toBeCloseTo(50);
		expect(arrow.width).toBeCloseTo(0);
		expect(arrow.height).toBeCloseTo(100);
	});
});
