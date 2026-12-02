using System.Globalization;
using System.Net.Http;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;

namespace Vector.Desktop.Controls;

internal sealed partial class ProjectView
{
    private JsonElement[] _boardColumns = [];
    private const string CardDragFormat = "Vector.KanbanCard";

    private UIElement BuildTodoBoard()
    {
        var row = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(12) };
        foreach (var column in _boardColumns.OrderBy(c => N(c, "position")))
            row.Children.Add(BuildTodoColumn(column));
        if (Can("EXECUTE"))
        {
            var add = Button("+ Добавить колонку", () => Run(CreateColumn));
            add.Width = 280;
            add.VerticalAlignment = VerticalAlignment.Top;
            row.Children.Add(add);
        }
        else if (_boardColumns.Length == 0) row.Children.Add(Muted("Колонок пока нет"));
        return new ScrollViewer { Content = row, HorizontalScrollBarVisibility = ScrollBarVisibility.Auto, VerticalScrollBarVisibility = ScrollBarVisibility.Disabled };
    }

    private UIElement BuildTodoColumn(JsonElement column)
    {
        int columnId = N(column, "column_id");
        var cards = A(P(column, "cards")).OrderBy(c => N(c, "position")).ToArray();
        var columnContent = new DockPanel();
        var header = new DockPanel { Margin = new Thickness(10) };
        if (Can("EXECUTE"))
        {
            var rename = Button("⋯", () => Run(() => RenameColumn(column)));
            rename.Padding = new Thickness(8, 2, 8, 2);
            DockPanel.SetDock(rename, Dock.Right);
            header.Children.Add(rename);
        }
        header.Children.Add(Text($"{S(column, "column_title")}  ·  {cards.Length}", 16, true));
        DockPanel.SetDock(header, Dock.Top);
        columnContent.Children.Add(header);
        if (Can("EXECUTE"))
        {
            var add = Button("+ Добавить карточку", () => Run(() => CreateCard(columnId)));
            add.Margin = new Thickness(10);
            DockPanel.SetDock(add, Dock.Bottom);
            columnContent.Children.Add(add);
        }
        var cardList = new StackPanel { Margin = new Thickness(8, 0, 8, 0), Background = System.Windows.Media.Brushes.Transparent };
        for (int i = 0; i < cards.Length; i++)
        {
            var card = cards[i];
            int index = i;
            var button = Button("", () => Run(() => EditCard(card)));
            button.HorizontalContentAlignment = HorizontalAlignment.Stretch;
            button.Padding = new Thickness(10);
            button.Margin = new Thickness(0, 0, 0, 8);
            var cardBody = new StackPanel();
            var cardTitle = Text((N(card, "status_id") == 1 ? "✓  " : "") + S(card, "title"), 15, true);
            cardBody.Children.Add(cardTitle);
            var tags = string.Join(" · ", A(P(card, "tags")).Select(t => S(t, "name")));
            if (tags.Length > 0) cardBody.Children.Add(Muted(tags, 12));
            if (ParseDate(S(card, "work_date")) is DateTime date)
                cardBody.Children.Add(Muted(date.ToString("dd.MM.yyyy"), 12));
            var people = new StackPanel { Orientation = Orientation.Horizontal };
            foreach (var person in A(P(card, "participants")))
            {
                var avatar = PersonAvatar(person, 24);
                avatar.Margin = new Thickness(0, 4, 4, 0);
                avatar.ToolTip = S(person, "username");
                people.Children.Add(avatar);
            }
            if (people.Children.Count > 0) cardBody.Children.Add(people);
            button.Content = cardBody;
            if (Can("WRITE"))
            {
                Point origin = default;
                bool dragArmed = false;
                button.PreviewMouseLeftButtonDown += (_, e) => { origin = e.GetPosition(button); dragArmed = true; };
                button.PreviewMouseLeftButtonUp += (_, _) => dragArmed = false;
                button.PreviewMouseMove += (_, e) =>
                {
                    if (!dragArmed || e.LeftButton != MouseButtonState.Pressed) return;
                    var position = e.GetPosition(button);
                    if (Math.Abs(position.X - origin.X) < SystemParameters.MinimumHorizontalDragDistance &&
                        Math.Abs(position.Y - origin.Y) < SystemParameters.MinimumVerticalDragDistance) return;
                    dragArmed = false;
                    button.ReleaseMouseCapture();
                    DragDrop.DoDragDrop(button, new DataObject(CardDragFormat, N(card, "id")), DragDropEffects.Move);
                };
                EnableCardDrop(button, columnId, index);
            }
            cardList.Children.Add(button);
        }
        var scroll = new ScrollViewer { Content = cardList, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        columnContent.Children.Add(scroll);
        var border = new Border { Child = columnContent, Width = 300, Margin = new Thickness(0, 0, 12, 0), CornerRadius = new CornerRadius(8), BorderThickness = new Thickness(1), VerticalAlignment = VerticalAlignment.Stretch };
        border.SetResourceReference(Border.BackgroundProperty, "Brush.Surface2");
        border.SetResourceReference(Border.BorderBrushProperty, "Brush.Border");
        if (Can("WRITE")) EnableCardDrop(border, columnId, cards.Length);
        return border;
    }

    private void EnableCardDrop(UIElement element, int columnId, int index)
    {
        element.AllowDrop = true;
        element.DragOver += (_, e) =>
        {
            e.Effects = e.Data.GetDataPresent(CardDragFormat) ? DragDropEffects.Move : DragDropEffects.None;
            e.Handled = true;
        };
        element.Drop += async (_, e) =>
        {
            e.Handled = true;
            if (e.Data.GetData(CardDragFormat) is not int cardId) return;
            var card = _boardColumns.SelectMany(c => A(P(c, "cards"))).FirstOrDefault(c => N(c, "id") == cardId);
            if (card.ValueKind != JsonValueKind.Object) return;
            int destination = index;
            if (N(card, "kanban_column_id") == columnId)
            {
                var source = _boardColumns.First(c => N(c, "column_id") == columnId);
                var ordered = A(P(source, "cards")).OrderBy(c => N(c, "position")).ToArray();
                var currentIndex = Array.FindIndex(ordered, c => N(c, "id") == cardId);
                if (currentIndex < destination) destination--;
                if (currentIndex == destination) return;
            }
            await Run(async () =>
            {
                await Api.RequestAsync<JsonElement>(HttpMethod.Patch, $"/api/kanban/cards/{cardId}/move", new { targetColumnId = columnId, index = destination });
                await Load(N(_current, "id"), null);
            });
        };
    }

    private async Task CreateColumn()
    {
        var panel = new StackPanel { Margin = new Thickness(24) };
        var title = Input("Название колонки");
        panel.Children.Add(title);
        if (!Dialog("Добавить колонку", panel, () => title.Text.Trim().Length > 0)) return;
        await Post("/api/kanban/columns", new { todoTaskId = N(_current, "id"), title = title.Text.Trim() });
        await Load(N(_current, "id"), null);
    }

    private async Task RenameColumn(JsonElement column)
    {
        var panel = new StackPanel { Margin = new Thickness(24) };
        var title = Input("Название колонки"); title.Text = S(column, "column_title");
        panel.Children.Add(title);
        if (!Dialog("Переименовать колонку", panel, () => title.Text.Trim().Length > 0)) return;
        await Api.RequestAsync<JsonElement>(HttpMethod.Patch, $"/api/kanban/columns/{N(column, "column_id")}", new { title = title.Text.Trim() });
        await Load(N(_current, "id"), null);
    }

    private async Task CreateCard(int columnId)
    {
        var panel = new StackPanel { Margin = new Thickness(24) };
        var title = Input("Название карточки");
        var description = Input("Описание");
        var date = new DatePicker();
        panel.Children.Add(Text("Название", 14, true)); panel.Children.Add(title);
        panel.Children.Add(Text("Описание", 14, true)); panel.Children.Add(description);
        panel.Children.Add(Text("Срок", 14, true)); panel.Children.Add(date);
        if (!Dialog("Добавить карточку", panel, () => title.Text.Trim().Length > 0)) return;
        await Post("/api/kanban/cards", new { columnId, title = title.Text.Trim(), description = description.Text.Trim(), workDate = DateIso(date.SelectedDate) });
        await Load(N(_current, "id"), null);
    }

    private async Task EditCard(JsonElement card)
    {
        int cardId = N(card, "id");
        bool canEdit = Can("EXECUTE"), canMove = Can("WRITE");
        var panel = new StackPanel { Margin = new Thickness(24) };
        var title = Input("Название карточки"); title.Text = S(card, "title"); title.IsReadOnly = !canEdit;
        var description = Input("Описание"); description.Text = S(card, "description"); description.IsReadOnly = !canEdit;
        description.TextWrapping = TextWrapping.Wrap; description.AcceptsReturn = true; description.MinHeight = 75;
        var date = new DatePicker { SelectedDate = ParseDate(S(card, "work_date")), IsEnabled = canEdit };
        var done = new CheckBox { Content = "Выполнена", IsChecked = N(card, "status_id") == 1, IsEnabled = canEdit };
        done.SetResourceReference(ForegroundProperty, "Brush.Text");
        var columns = new ComboBox { IsEnabled = canMove };
        foreach (var column in _boardColumns)
            columns.Items.Add(new ComboBoxItem { Content = S(column, "column_title"), Tag = N(column, "column_id") });
        columns.SelectedItem = columns.Items.Cast<ComboBoxItem>().FirstOrDefault(c => (int)c.Tag == N(card, "kanban_column_id"));
        foreach (var (label, field) in new (string, UIElement)[] { ("Название", title), ("Описание", description), ("Срок", date), ("Колонка", columns) })
        {
            panel.Children.Add(Text(label, 14, true)); panel.Children.Add(field);
        }
        panel.Children.Add(done);
        if (!Dialog("Карточка", panel, canEdit || canMove ? () => title.Text.Trim().Length > 0 : null)) return;
        if (canEdit && (title.Text.Trim() != S(card, "title") || description.Text.Trim() != S(card, "description") || date.SelectedDate != ParseDate(S(card, "work_date"))))
            await Api.RequestAsync<JsonElement>(HttpMethod.Patch, $"/api/kanban/cards/{cardId}/details", new { title = title.Text.Trim(), description = description.Text.Trim(), workDate = DateIso(date.SelectedDate) });
        if (canEdit && done.IsChecked != (N(card, "status_id") == 1))
            await Api.RequestAsync<JsonElement>(HttpMethod.Patch, $"/api/kanban/cards/{cardId}/status", new { cardStatusId = done.IsChecked == true ? 1 : 0 });
        if (canMove && columns.SelectedItem is ComboBoxItem selected && (int)selected.Tag != N(card, "kanban_column_id"))
            await Api.RequestAsync<JsonElement>(HttpMethod.Patch, $"/api/kanban/cards/{cardId}/move", new { targetColumnId = (int)selected.Tag });
        if (canEdit || canMove) await Load(N(_current, "id"), null);
    }

    private static string? DateIso(DateTime? date) => date?.ToString("yyyy-MM-dd'T'00:00:00.000'Z'", CultureInfo.InvariantCulture);
}
