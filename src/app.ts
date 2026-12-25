import type { Task, TaskFormData, TaskPriority, TaskStatus } from "./types.js";

const STORAGE_KEY = "kanban_tasks_ts_v1";
const COUNTER_KEY = "kanban_tasks_counter_v1";

class TaskStorageService {
  getTasks(): Task[] {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];

    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as Task[]) : [];
    } catch {
      return [];
    }
  }

  saveTasks(tasks: Task[]): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  }

  getNextCode(): string {
    const current = Number(localStorage.getItem(COUNTER_KEY) ?? "0");
    const next = Number.isFinite(current) ? current + 1 : 1;
    localStorage.setItem(COUNTER_KEY, String(next));
    return `#${String(next).padStart(3, "0")}`;
  }
}

function getTodayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDueDate(isoDate: string): string {
  if (!isoDate) return "";
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const monthIndex = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthName = months[monthIndex] ?? parts[1];
  return `${monthName} ${day}`;
}

function formatRelativeTime(timestamp: number): string {
  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSeconds < 60) return "Just now";
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

class KanbanApp {
  private readonly storage = new TaskStorageService();
  private tasks: Task[] = [];
  private editingTaskId: string | null = null;

  // DOM References
  private readonly openModalBtn = document.getElementById("openModalBtn") as HTMLButtonElement;
  private readonly closeModalBtn = document.getElementById("closeModalBtn") as HTMLButtonElement;
  private readonly cancelModalBtn = document.getElementById("cancelModalBtn") as HTMLButtonElement;
  private readonly taskModal = document.getElementById("taskModal") as HTMLDivElement;
  private readonly modalTitle = document.getElementById("modalTitle") as HTMLHeadingElement;
  private readonly submitTaskBtn = document.getElementById("submitTaskBtn") as HTMLButtonElement;
  private readonly taskForm = document.getElementById("taskForm") as HTMLFormElement;
  private readonly titleInput = document.getElementById("taskTitle") as HTMLInputElement;
  private readonly prioritySelect = document.getElementById("taskPriority") as HTMLSelectElement;
  private readonly dueDateInput = document.getElementById("taskDueDate") as HTMLInputElement;
  private readonly dueDateError = document.getElementById("dueDateError") as HTMLElement;
  private readonly descriptionInput = document.getElementById("taskDescription") as HTMLTextAreaElement;
  private readonly charCount = document.getElementById("charCount") as HTMLSpanElement;

  private readonly todoList = document.getElementById("todoList") as HTMLDivElement;
  private readonly progressList = document.getElementById("progressList") as HTMLDivElement;
  private readonly completedList = document.getElementById("completedList") as HTMLDivElement;

  private readonly todoCount = document.getElementById("todoCount") as HTMLParagraphElement;
  private readonly progressCount = document.getElementById("progressCount") as HTMLParagraphElement;
  private readonly completedCount = document.getElementById("completedCount") as HTMLParagraphElement;

  constructor() {
    this.tasks = this.storage.getTasks();
    this.bindEvents();
    this.render();
  }

  private bindEvents(): void {
    this.openModalBtn.addEventListener("click", () => this.openModal());
    this.closeModalBtn.addEventListener("click", () => this.closeModal());
    this.cancelModalBtn.addEventListener("click", () => this.closeModal());

    this.taskModal.addEventListener("click", (event: MouseEvent) => {
      if (event.target === this.taskModal) {
        this.closeModal();
      }
    });

    this.descriptionInput.addEventListener("input", () => {
      this.charCount.textContent = String(this.descriptionInput.value.length);
    });

    this.dueDateInput.addEventListener("change", () => {
      this.validateDueDate();
    });

    this.taskForm.addEventListener("submit", (event: SubmitEvent) => {
      event.preventDefault();
      this.handleFormSubmit();
    });

    document.addEventListener("click", (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const actionBtn = target?.closest<HTMLButtonElement>("[data-action]");
      if (!actionBtn) return;

      const action = actionBtn.dataset.action;
      const taskId = actionBtn.dataset.id;
      if (!action || !taskId) return;

      if (action === "edit") {
        this.openModal(taskId);
      } else if (action === "delete") {
        this.deleteTask(taskId);
      } else if (action === "status") {
        const nextStatus = actionBtn.dataset.status as TaskStatus | undefined;
        if (nextStatus) {
          this.updateTaskStatus(taskId, nextStatus);
        }
      }
    });
  }

  private openModal(taskId?: string): void {
    this.resetValidation();

    if (taskId) {
      const existing = this.tasks.find((t) => t.id === taskId);
      if (!existing) return;

      this.editingTaskId = existing.id;
      this.modalTitle.textContent = "Edit Task";
      this.submitTaskBtn.textContent = "Save Changes";
      this.titleInput.value = existing.title;
      this.prioritySelect.value = existing.priority;
      this.dueDateInput.value = existing.dueDate;
      this.descriptionInput.value = existing.description;
      this.charCount.textContent = String(existing.description.length);
    } else {
      this.editingTaskId = null;
      this.modalTitle.textContent = "Create New Task";
      this.submitTaskBtn.textContent = "+ Add Task";
      this.taskForm.reset();
      this.prioritySelect.value = "MEDIUM";
      this.charCount.textContent = "0";
    }

    this.taskModal.classList.remove("hidden");
    this.titleInput.focus();
  }

  private closeModal(): void {
    this.taskModal.classList.add("hidden");
    this.editingTaskId = null;
    this.resetValidation();
  }

  private resetValidation(): void {
    this.dueDateInput.classList.remove("input-error");
    this.dueDateError.classList.add("hidden");
  }

  private validateDueDate(): boolean {
    const value = this.dueDateInput.value.trim();
    if (!value) {
      this.resetValidation();
      return true;
    }

    const isPast = value < getTodayISO();
    this.dueDateInput.classList.toggle("input-error", isPast);
    this.dueDateError.classList.toggle("hidden", !isPast);
    return !isPast;
  }

  private handleFormSubmit(): void {
    const title = this.titleInput.value.trim();
    if (!title) {
      this.titleInput.focus();
      return;
    }

    if (!this.validateDueDate()) {
      this.dueDateInput.focus();
      return;
    }

    const formData: TaskFormData = {
      title,
      priority: this.prioritySelect.value as TaskPriority,
      dueDate: this.dueDateInput.value.trim(),
      description: this.descriptionInput.value.trim().slice(0, 500),
    };

    if (this.editingTaskId) {
      this.tasks = this.tasks.map((task) =>
        task.id === this.editingTaskId
          ? {
              ...task,
              title: formData.title,
              priority: formData.priority,
              dueDate: formData.dueDate,
              description: formData.description,
              updatedAt: Date.now(),
            }
          : task
      );
    } else {
      const now = Date.now();
      const newTask: Task = {
        id: crypto.randomUUID(),
        code: this.storage.getNextCode(),
        title: formData.title,
        priority: formData.priority,
        dueDate: formData.dueDate,
        description: formData.description,
        status: "todo",
        createdAt: now,
        updatedAt: now,
      };
      this.tasks.push(newTask);
    }

    this.storage.saveTasks(this.tasks);
    this.render();
    this.closeModal();
  }

  private updateTaskStatus(taskId: string, status: TaskStatus): void {
    this.tasks = this.tasks.map((task) =>
      task.id === taskId ? { ...task, status, updatedAt: Date.now() } : task
    );
    this.storage.saveTasks(this.tasks);
    this.render();
  }

  private deleteTask(taskId: string): void {
    this.tasks = this.tasks.filter((task) => task.id !== taskId);
    this.storage.saveTasks(this.tasks);
    this.render();
  }

  private render(): void {
    const todoTasks = this.tasks.filter((t) => t.status === "todo");
    const progressTasks = this.tasks.filter((t) => t.status === "in-progress");
    const completedTasks = this.tasks.filter((t) => t.status === "completed");

    this.todoCount.textContent = `${todoTasks.length} ${todoTasks.length === 1 ? "task" : "tasks"}`;
    this.progressCount.textContent = `${progressTasks.length} ${progressTasks.length === 1 ? "task" : "tasks"}`;
    this.completedCount.textContent = `${completedTasks.length} ${completedTasks.length === 1 ? "task" : "tasks"}`;

    this.todoList.innerHTML = this.renderColumnCards(todoTasks);
    this.progressList.innerHTML = this.renderColumnCards(progressTasks);
    this.completedList.innerHTML = this.renderColumnCards(completedTasks);
  }

  private renderColumnCards(tasks: Task[]): string {
    if (tasks.length === 0) {
      return `
        <div class="empty-state">
          <i class="fa-regular fa-folder-open"></i>
          <strong>No tasks yet</strong>
          <span>Click + to add one</span>
        </div>
      `;
    }

    return tasks.map((task) => this.renderCard(task)).join("");
  }

  private renderCard(task: Task): string {
    const priorityClass = task.priority.toLowerCase();
    const dotClass = `dot-${task.status}`;
    const formattedDue = formatDueDate(task.dueDate);
    const relativeTime = formatRelativeTime(task.updatedAt);

    const actionButtons = this.renderStatusButtons(task);

    return `
      <article class="task-card" data-id="${escapeHtml(task.id)}">
        <div class="card-top">
          <span class="task-code">
            <i class="fa-solid fa-circle ${dotClass}"></i> ${escapeHtml(task.code)}
          </span>
          <div class="card-actions">
            <button class="icon-btn" type="button" data-action="edit" data-id="${escapeHtml(task.id)}" title="Edit">
              <i class="fa-solid fa-pen"></i>
            </button>
            <button class="icon-btn delete" type="button" data-action="delete" data-id="${escapeHtml(task.id)}" title="Delete">
              <i class="fa-regular fa-trash-can"></i>
            </button>
          </div>
        </div>

        <h3 class="task-title">${escapeHtml(task.title)}</h3>

        ${task.description ? `<p class="task-desc">${escapeHtml(task.description)}</p>` : ""}

        <div class="badges-row">
          <span class="priority-badge ${priorityClass}">• ${escapeHtml(task.priority)}</span>
          ${task.status === "completed" ? `<span class="done-badge">✓ DONE</span>` : ""}
        </div>

        <div class="meta-row">
          ${
            formattedDue
              ? `<span class="meta-item"><i class="fa-regular fa-calendar"></i> ${escapeHtml(formattedDue)}</span>`
              : ""
          }
          <span class="meta-item"><i class="fa-regular fa-clock"></i> ${escapeHtml(relativeTime)}</span>
        </div>

        <div class="card-footer-btns">
          ${actionButtons}
        </div>
      </article>
    `;
  }

  private renderStatusButtons(task: Task): string {
    if (task.status === "todo") {
      return `
        <button class="status-btn btn-start" type="button" data-action="status" data-id="${escapeHtml(task.id)}" data-status="in-progress">
          <i class="fa-solid fa-play"></i> Start
        </button>
        <button class="status-btn btn-complete" type="button" data-action="status" data-id="${escapeHtml(task.id)}" data-status="completed">
          <i class="fa-solid fa-check"></i> Complete
        </button>
      `;
    }

    if (task.status === "in-progress") {
      return `
        <button class="status-btn btn-todo" type="button" data-action="status" data-id="${escapeHtml(task.id)}" data-status="todo">
          <i class="fa-solid fa-rotate-left"></i> To Do
        </button>
        <button class="status-btn btn-complete" type="button" data-action="status" data-id="${escapeHtml(task.id)}" data-status="completed">
          <i class="fa-solid fa-check"></i> Complete
        </button>
      `;
    }

    return `
      <button class="status-btn btn-todo" type="button" data-action="status" data-id="${escapeHtml(task.id)}" data-status="todo">
        <i class="fa-solid fa-rotate-left"></i> To Do
      </button>
      <button class="status-btn btn-start" type="button" data-action="status" data-id="${escapeHtml(task.id)}" data-status="in-progress">
        <i class="fa-solid fa-play"></i> Start
      </button>
    `;
  }
}

new KanbanApp();