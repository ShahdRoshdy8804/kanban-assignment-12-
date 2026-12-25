export type TaskStatus = "todo" | "in-progress" | "completed";

export type TaskPriority = "LOW" | "MEDIUM" | "HIGH";

export interface Task {
  id: string;
  code: string; // e.g. #001
  title: string;
  priority: TaskPriority;
  dueDate: string; // YYYY-MM-DD or ""
  description: string;
  status: TaskStatus;
  createdAt: number;
  updatedAt: number;
}

export interface TaskFormData {
  title: string;
  priority: TaskPriority;
  dueDate: string;
  description: string;
}