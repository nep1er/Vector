using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;

namespace Vector.Desktop.Controls;

internal sealed partial class ProjectView
{
    private string? _storageError;
    private StackPanel? _storageCards;

    private async Task LoadStorages()
    {
        try
        {
            _storages = A(await Get($"/api/storage/project/{_id}")).ToArray();
            _storageError = null;
        }
        catch (Services.ApiException ex) when (ex.Status != 401)
        {
            _storageError = ex.Message;
        }
    }

    private UIElement BuildStorageBar()
    {
        var row = new StackPanel { Orientation = Orientation.Horizontal };
        var title = Muted("ХРАНИЛИЩА", 13);
        title.Margin = new Thickness(0, 0, 14, 0);
        row.Children.Add(title);
        _storageCards = new StackPanel { Orientation = Orientation.Horizontal };
        row.Children.Add(_storageCards);
        RenderStorageCards();
        var scroll = new ScrollViewer { Content = row, HorizontalScrollBarVisibility = ScrollBarVisibility.Auto, VerticalScrollBarVisibility = ScrollBarVisibility.Disabled };
        var bar = new Border { Child = scroll, BorderThickness = new Thickness(0, 1, 0, 0), Padding = new Thickness(16, 8, 16, 8) };
        bar.SetResourceReference(Border.BackgroundProperty, "Brush.Surface");
        bar.SetResourceReference(Border.BorderBrushProperty, "Brush.BorderStrong");
        return bar;
    }

    private void RenderStorageCards()
    {
        if (_storageCards == null) return;
        _storageCards.Children.Clear();
        if (_storageError != null)
        {
            _storageCards.Children.Add(Text(_storageError, 14));
            _storageCards.Children.Add(Button("Повторить", () => Run(async () => { await LoadStorages(); RenderStorageCards(); })));
            return;
        }

        foreach (var folder in _storages)
        {
            var button = Button("", () => Run(() => OpenStorage(N(folder, "id"))));
            button.Padding = new Thickness(10, 5, 10, 5);
            button.Margin = new Thickness(0, 0, 8, 0);
            button.MaxWidth = 260;
            button.SetResourceReference(BackgroundProperty, "Brush.Surface2");
            var card = new StackPanel { Orientation = Orientation.Horizontal };
            card.Children.Add(ProjectIcon.Create("folder", 20, button.Foreground));
            var name = Text(S(folder, "name"), 14);
            name.Margin = new Thickness(8, 0, 8, 0);
            name.TextWrapping = TextWrapping.NoWrap;
            name.TextTrimming = TextTrimming.CharacterEllipsis;
            name.MaxWidth = 130;
            card.Children.Add(name);
            if (A(P(folder, "visible_roles")).Any())
                card.Children.Add(Muted("(PRIVATE)", 11));
            card.Children.Add(Chip(A(P(folder, "files")).Count().ToString()));
            button.Content = card;
            _storageCards.Children.Add(button);
        }
        if (_storages.Length == 0)
        {
            var empty = Muted("Хранилищ пока нет", 14);
            empty.Margin = new Thickness(0, 0, 8, 0);
            _storageCards.Children.Add(empty);
        }
        if (Can("EXECUTE"))
        {
            var create = new Button { Content = "+  Создать хранилище" };
            create.SetResourceReference(StyleProperty, "NewStorageButton");
            create.Click += async (_, _) => await Run(CreateStorage);
            _storageCards.Children.Add(create);
        }
    }

    private async Task CreateStorage()
    {
        var panel = new StackPanel { Margin = new Thickness(24) };
        var name = Input("Название хранилища");
        name.MaxLength = 100;
        panel.Children.Add(name);
        if (!Dialog("Создать хранилище", panel, () => name.Text.Trim().Length > 0)) return;
        var folder = await Post($"/api/storage/project/{_id}", new { name = name.Text.Trim(), roleIds = Array.Empty<int>() });
        await LoadStorages();
        RenderStorageCards();
        await OpenStorage(N(folder, "id"));
    }

    private async Task OpenStorage(int folderId)
    {
        var folder = _storages.FirstOrDefault(f => N(f, "id") == folderId);
        if (folder.ValueKind != JsonValueKind.Object) return;
        var window = CreateProjectDialog(S(folder, "name"), 720);
        var panel = new StackPanel { Margin = new Thickness(24) };
        window.Content = new ScrollViewer { Content = panel, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        void RenderFolder()
        {
            panel.Children.Clear();
            window.Title = S(folder, "name");
            var error = Text("", 14);
            error.SetResourceReference(TextBlock.ForegroundProperty, "Brush.Danger");
            async Task Change(Func<Task> action)
            {
                panel.IsEnabled = false;
                error.Text = "";
                try
                {
                    await action();
                    await LoadStorages();
                    RenderStorageCards();
                    if (_storageError != null) throw new InvalidOperationException(_storageError);
                    folder = _storages.FirstOrDefault(f => N(f, "id") == folderId);
                    if (folder.ValueKind != JsonValueKind.Object) window.Close();
                    else RenderFolder();
                }
                catch (Exception ex) { error.Text = ex.Message; }
                finally { panel.IsEnabled = true; }
            }

            var manage = Can("EXECUTE");
            var name = Input("Название"); name.Text = S(folder, "name"); name.MaxLength = 100;
            var description = Input("Описание"); description.Text = S(folder, "description");
            if (manage)
            {
                panel.Children.Add(Text("Название", 14, true)); panel.Children.Add(name);
                panel.Children.Add(Text("Описание", 14, true)); panel.Children.Add(description);
                panel.Children.Add(Button("Сохранить описание", () => Change(async () =>
                {
                    if (string.IsNullOrWhiteSpace(name.Text)) throw new InvalidOperationException("Введите название");
                    await Api.RequestAsync<JsonElement>(HttpMethod.Patch, $"/api/storage/{folderId}", new { name = name.Text.Trim(), description = description.Text.Trim() });
                })));
                panel.Children.Add(Text("Кто видит хранилище (без выбранных ролей — все участники)", 14, true));
                var checks = new List<CheckBox>();
                var visible = A(P(folder, "visible_roles")).Select(r => N(r, "id")).ToHashSet();
                foreach (var role in _roles)
                {
                    var check = new CheckBox { Content = S(role, "name"), Tag = N(role, "id"), IsChecked = visible.Contains(N(role, "id")), Margin = new Thickness(0, 4, 0, 4) };
                    check.SetResourceReference(ForegroundProperty, "Brush.Text");
                    checks.Add(check); panel.Children.Add(check);
                }
                panel.Children.Add(Button("Сохранить видимость", () => Change(async () =>
                {
                    await Api.RequestAsync<JsonElement>(HttpMethod.Put, $"/api/storage/{folderId}/visibility", new { roleIds = checks.Where(c => c.IsChecked == true).Select(c => (int)c.Tag).ToArray() });
                })));
            }
            else panel.Children.Add(Muted(string.IsNullOrWhiteSpace(S(folder, "description")) ? "Без описания" : S(folder, "description")));

            var files = A(P(folder, "files")).ToArray();
            panel.Children.Add(Text($"Содержимое ({files.Length})", 18, true));
            foreach (var file in files)
            {
                int fileId = N(file, "id");
                string fileName = S(file, "name");
                bool link = S(file, "resource_type") == "LINK";
                var actions = new List<Button>();
                actions.Add(Button(link ? "Открыть" : "Скачать", async () =>
                {
                    try
                    {
                        if (link)
                        {
                            if (!Uri.TryCreate(S(file, "resource_path"), UriKind.Absolute, out var uri) || (uri.Scheme != "https" && uri.Scheme != "http"))
                                throw new InvalidOperationException("Неверный адрес ссылки");
                            Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
                        }
                        else
                        {
                            var save = new SaveFileDialog { FileName = Path.GetFileName(fileName) };
                            if (save.ShowDialog(window) == true)
                                await Api.DownloadAsync($"/api/storage/files/{fileId}/download", save.FileName);
                        }
                    }
                    catch (Exception ex) { error.Text = ex.Message; }
                }));
                if (manage)
                {
                    actions.Add(Button("Переименовать", async () =>
                    {
                        var edit = new StackPanel { Margin = new Thickness(24) };
                        var input = Input("Название"); input.Text = fileName; input.MaxLength = 255;
                        edit.Children.Add(input);
                        if (!Dialog("Новое название", edit, () => input.Text.Trim().Length > 0, window)) return;
                        await Change(async () => { await Api.RequestAsync<JsonElement>(HttpMethod.Patch, $"/api/storage/files/{fileId}", new { name = input.Text.Trim() }); });
                    }));
                    actions.Add(Button("Удалить", () => Change(async () =>
                    {
                        if (MessageBox.Show(window, $"Удалить «{fileName}»?", "Vector", MessageBoxButton.YesNo) == MessageBoxResult.Yes)
                            await Delete($"/api/storage/files/{fileId}");
                    })));
                }
                panel.Children.Add(Row(fileName, link ? S(file, "resource_path") : S(file, "uploader_name"), actions.ToArray()));
            }
            if (files.Length == 0) panel.Children.Add(Muted("Здесь пока ничего нет."));
            if (manage)
            {
                async Task Upload(string[] paths)
                {
                    await Change(async () =>
                    {
                        foreach (var path in paths)
                        {
                            if (new FileInfo(path).Length > 25 * 1024 * 1024)
                                throw new InvalidOperationException($"Файл «{Path.GetFileName(path)}» больше 25 МБ");
                        }
                        foreach (var path in paths)
                        {
                            using var content = new StreamContent(File.OpenRead(path));
                            content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
                            content.Headers.Add("X-File-Name", Uri.EscapeDataString(Path.GetFileName(path)));
                            await Post($"/api/storage/{folderId}/upload", content);
                        }
                    });
                }
                var upload = Button("Выбрать файлы или перетащить сюда (до 25 МБ)", async () =>
                {
                    var picker = new OpenFileDialog { Multiselect = true };
                    if (picker.ShowDialog(window) == true) await Upload(picker.FileNames);
                });
                upload.AllowDrop = true;
                upload.DragOver += (_, e) => { e.Effects = e.Data.GetDataPresent(DataFormats.FileDrop) ? DragDropEffects.Copy : DragDropEffects.None; e.Handled = true; };
                upload.Drop += async (_, e) => { if (e.Data.GetData(DataFormats.FileDrop) is string[] paths) await Upload(paths); };
                panel.Children.Add(upload);
                var url = Input("https://…");
                var linkName = Input("Название ссылки (необязательно)"); linkName.MaxLength = 255;
                panel.Children.Add(url); panel.Children.Add(linkName);
                panel.Children.Add(Button("+ Добавить ссылку", () => Change(async () =>
                {
                    var address = url.Text.Trim();
                    if (!Uri.TryCreate(address, UriKind.Absolute, out var uri) || (uri.Scheme != "http" && uri.Scheme != "https"))
                        throw new InvalidOperationException("Введите адрес http:// или https://");
                    await Post($"/api/storage/{folderId}/files", new { resourceType = "LINK", name = string.IsNullOrWhiteSpace(linkName.Text) ? address : linkName.Text.Trim(), resourcePath = address });
                })));
                panel.Children.Add(Button("Удалить хранилище", () => Change(async () =>
                {
                    if (MessageBox.Show(window, $"Удалить «{S(folder, "name")}» и всё содержимое?", "Vector", MessageBoxButton.YesNo, MessageBoxImage.Warning) == MessageBoxResult.Yes)
                        await Delete($"/api/storage/{folderId}");
                })));
            }
            panel.Children.Add(error);
            panel.Children.Add(Button("Закрыть", () => { window.Close(); return Task.CompletedTask; }));
        }

        RenderFolder();
        window.ShowDialog();
        await LoadStorages();
        RenderStorageCards();
    }

    private Window CreateProjectDialog(string title, double width)
    {
        var window = new Window
        {
            Title = title, Width = width, MaxHeight = SystemParameters.WorkArea.Height * .9,
            Owner = Window.GetWindow(this), SizeToContent = SizeToContent.Height, WindowStartupLocation = WindowStartupLocation.CenterOwner
        };
        window.Resources.MergedDictionaries.Add(new ResourceDictionary { Source = new Uri("/Vector.Desktop;component/Resources/SectionStyles.xaml", UriKind.Relative) });
        window.SetResourceReference(Window.BackgroundProperty, "Brush.Background");
        return window;
    }
}
