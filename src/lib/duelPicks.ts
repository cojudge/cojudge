export const levels = ['Easy', 'Medium', 'Hard'] as const;
export const defaultPoints = { Easy: 100, Medium: 200, Hard: 300 };
export type PickRequest = {
    ids: string[];
    label: string;
    count: number;
    points: Partial<typeof defaultPoints>;
};
export type DuelCatalog = {
    problems: { id: string; title: string; difficulty: string; category?: string }[];
    courses: { id: string; title: string; categories: Record<string, string[]> }[];
};

export function levelOf(difficulty: string) {
    return levels.find(level => level.toLowerCase() === difficulty.toLowerCase());
}
