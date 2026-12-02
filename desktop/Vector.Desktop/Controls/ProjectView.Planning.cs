using System.Globalization;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;

namespace Vector.Desktop.Controls;

internal sealed partial class ProjectView
{
    private async Task Shift()
    {
        var history = A(await Get($"/api/task-shifts/projects/{_id}")).ToArray();
        var window = CreateProjectDialog("Смещение сроков", 720);
        var panel = new StackPanel { Margin = new Thickness(24) };
        window.Content = new ScrollViewer { Content = panel, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        var error = Text("", 14);
        error.SetResourceReference(TextBlock.ForegroundProperty, "Brush.Danger");
        async Task Action(Func<Task> work)
        {
            panel.IsEnabled = false;
            error.Text = "";
            try { await work(); }
            catch (Exception ex) { error.Text = ex.Message; }
            finally { panel.IsEnabled = true; }
        }

        bool changed = false;
        void Render()
        {
            panel.Children.Clear();
            if (Can("EXECUTE"))
            {
                panel.Children.Add(Text($"Сместить задачи этапа «{S(_current, "title")}»", 18, true));
                var date = new DatePicker { SelectedDate = DateTime.Today };
                var amount = Input("Количество дней"); amount.Text = "7";
                var direction = new ComboBox { ItemsSource = new[] { "Позже", "Раньше" }, SelectedIndex = 0 };
                var comment = Input("Комментарий"); comment.MaxLength = 1000;
                foreach (var (label, field) in new (string, UIElement)[] { ("С какой даты", date), ("На сколько дней", amount), ("Направление", direction), ("Комментарий", comment) })
                {
                    panel.Children.Add(Text(label, 14, true)); panel.Children.Add(field);
                }
                var preview = new StackPanel();
                string fromDate = "";
                int days = 0;
                var apply = Button("Сместить", () => Action(async () =>
                {
                    await Post($"/api/task-shifts/projects/{_id}/apply", new { roadmapId = N(_current, "id"), fromDate, days, comment = comment.Text.Trim() });
                    changed = true;
                    history = A(await Get($"/api/task-shifts/projects/{_id}")).ToArray();
                    Render();
                }), true);
                apply.IsEnabled = false;
                void Invalidate() { apply.IsEnabled = false; preview.Children.Clear(); }
                date.SelectedDateChanged += (_, _) => Invalidate();
                amount.TextChanged += (_, _) => Invalidate();
                direction.SelectionChanged += (_, _) => Invalidate();
                panel.Children.Add(Button("Предпросмотр", () => Action(async () =>
                {
                    Invalidate();
                    if (date.SelectedDate == null || !int.TryParse(amount.Text, out int n) || n < 1 || n > 3650)
                        throw new InvalidOperationException("Укажите дату и число дней от 1 до 3650");
                    fromDate = date.SelectedDate.Value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                    days = direction.SelectedIndex == 1 ? -n : n;
                    var plan = await Post($"/api/task-shifts/projects/{_id}/preview", new { roadmapId = N(_current, "id"), fromDate, days });
                    var items = A(P(plan, "items")).ToArray();
                    preview.Children.Add(Text($"Будет перенесено задач: {items.Length}", 16, true));
                    foreach (var item in items.Concat(A(P(plan, "containers"))))
                        preview.Children.Add(Text($"{S(item, "title")} · {ShiftRange(item, "old")} → {ShiftRange(item, "new")}", 14));
                    apply.IsEnabled = items.Length > 0;
                })));
                panel.Children.Add(preview);
                panel.Children.Add(apply);
            }
            panel.Children.Add(Text("История смещений", 18, true));
            if (history.Length == 0) panel.Children.Add(Muted("Смещений пока не было."));
            foreach (var record in history)
            {
                int shiftId = N(record, "id");
                bool reverted = S(record, "reverted_at").Length > 0;
                var details = new StackPanel();
                var buttons = new List<Button> { Button("Подробнее", () => Action(async () =>
                {
                    if (details.Children.Count > 0) { details.Children.Clear(); return; }
                    var result = await Get($"/api/task-shifts/{shiftId}");
                    foreach (var item in A(P(result, "items")))
                        details.Children.Add(Text($"{S(item, "task_title")} · {ShiftRange(item, "old")} → {ShiftRange(item, "new")}", 14));
                })) };
                if (Can("EXECUTE") && !reverted)
                    buttons.Add(Button("Отменить смещение", () => Action(async () =>
                    {
                        if (MessageBox.Show(window, "Отменить смещение сроков?", "Vector", MessageBoxButton.YesNo) != MessageBoxResult.Yes) return;
                        var result = await Post($"/api/task-shifts/{shiftId}/undo");
                        changed = true;
                        MessageBox.Show(window, $"Возвращено: {N(result, "restored")}, пропущено: {N(result, "skipped")}", "Vector");
                        history = A(await Get($"/api/task-shifts/projects/{_id}")).ToArray();
                        Render();
                    })));
                panel.Children.Add(Row($"{N(record, "shift_days"):+0;-0;0} дн. · {S(record, "roadmap_title")}", $"{S(record, "from_date")} · задач: {N(record, "tasks_count")} · {S(record, "comment")}{(reverted ? " · Отменено" : "")}", buttons.ToArray()));
                panel.Children.Add(details);
            }
            panel.Children.Add(error);
            panel.Children.Add(Button("Закрыть", () => { window.Close(); return Task.CompletedTask; }));
        }

        Render();
        window.ShowDialog();
        if (changed) await Load(N(_current, "id"), _selectedId);
    }

    private static string ShiftRange(JsonElement item, string prefix) =>
        $"{ParseDate(S(item, prefix + "_start")):dd.MM.yyyy} — {ParseDate(S(item, prefix + "_end")):dd.MM.yyyy}";

    private async Task Dashboard()
    {
        var data = await Get($"/api/dashboard/projects/{_id}");
        var panel = new StackPanel { Margin = new Thickness(24) };
        var tasks = P(data, "tasks");
        var cards = P(data, "cards");
        panel.Children.Add(Text(S(_project, "title"), 22, true));
        panel.Children.Add(Text($"Задачи: {N(tasks, "total")} · Выполнено: {N(tasks, "done")} · Просрочено: {N(tasks, "overdue")} · Без дат: {N(tasks, "no_dates")}", 16));
        panel.Children.Add(Text($"Карточки: {N(cards, "total")} · Выполнено: {N(cards, "done")} · Просрочено: {N(cards, "overdue")}", 16));
        foreach (var (key, caption) in new[] { ("overdue_list", "Просроченные задачи"), ("soon_list", "Ближайшие сроки"), ("todo_progress", "Прогресс ToDo") })
        {
            panel.Children.Add(Text(caption, 18, true));
            foreach (var task in A(P(data, key)))
                panel.Children.Add(Text(S(task, "title") + " · " + (key == "todo_progress" ? $"{N(task, "cards_done")}/{N(task, "cards_total")}" : $"{ParseDate(S(task, "end_date")):dd.MM.yyyy}"), 14));
        }
        panel.Children.Add(Text("Участники", 18, true));
        foreach (var person in A(P(data, "people")))
            panel.Children.Add(Text($"{S(person, "username")} · {N(person, "assigned")} назначено · {N(person, "done")} выполнено · {N(person, "overdue")} просрочено", 14));
        Dialog("Дашборд проекта", panel, null);
    }
}
