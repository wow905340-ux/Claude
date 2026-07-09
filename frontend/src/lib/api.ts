export type TaskStatus = 'backlog' | 'todo' | 'in_progress' | 'done';
export type Priority = 'low' | 'medium' | 'high' | 'critical';

export interface Task {
  id: string;
  project_id: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: Priority;
  estimate_hours: number;
  tags: string[];
}

export interface Project {
  id: string;
  name: string;
  description?: string;
}

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000';

export async function decomposeGoal(goal: string): Promise<{ tasks: Omit<Task, 'id' | 'project_id' | 'status'>[] }> {
  const response = await fetch(`${apiBaseUrl}/api/ai/decompose`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ goal }),
  });
  if (!response.ok) throw new Error('Unable to decompose goal');
  return response.json();
}
