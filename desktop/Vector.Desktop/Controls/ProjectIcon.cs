using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Shapes;

namespace Vector.Desktop.Controls;

// Geometry from the shared Web SVG icons, rendered with native WPF paths.
internal static class ProjectIcon
{
    internal static Viewbox Create(string name, double size, Brush? foreground = null)
    {
        var canvas = new Canvas { Width = 24, Height = 24 };
        var parts = name switch
        {
            "users" => new (string, bool)[] { ("M5.5,8 A3.5,3.5 0 1 0 12.5,8 A3.5,3.5 0 1 0 5.5,8 Z", false), ("M2 20v-1.5a4.5 4.5 0 0 1 4.5-4.5h5a4.5 4.5 0 0 1 4.5 4.5V20", false), ("M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.4a4.5 4.5 0 0 1 3.5 4.1V20", false) },
            "user-plus" => new (string, bool)[] { ("M5,8 A4,4 0 1 0 13,8 A4,4 0 1 0 5,8 Z", false), ("M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2", false), ("M19 8v6M16 11h6", false) },
            "filter" => new (string, bool)[] { ("M3 5h18l-7 8v6l-4 2v-8z", false) },
            "shift" => new (string, bool)[] { ("M3 7h10M3 17h10M9 3l4 4-4 4M15 13l-4 4 4 4M17 7h4M17 17h4", false) },
            "dashboard" => new (string, bool)[] { ("M3 3h8v10H3zM13 3h8v6h-8zM13 11h8v10h-8zM3 15h8v6H3z", false) },
            "plus" => new (string, bool)[] { ("M12 5v14M5 12h14", false) },
            "minus" => new (string, bool)[] { ("M5 12h14", false) },
            "theme" => new (string, bool)[] { ("M4,12 A8,8 0 1 0 20,12 A8,8 0 1 0 4,12 Z", false), ("M12 4v16", false), ("M12 4a8 8 0 0 1 0 16z", true) },
            "settings" => new (string, bool)[] { ("M3 6h9M16 6h5M3 12h3M10 12h11M3 18h11M18 18h3", false), ("M12,6 A2,2 0 1 0 16,6 A2,2 0 1 0 12,6 Z", false), ("M6,12 A2,2 0 1 0 10,12 A2,2 0 1 0 6,12 Z", false), ("M14,18 A2,2 0 1 0 18,18 A2,2 0 1 0 14,18 Z", false) },
            "folder" => new (string, bool)[] { ("M3 6h6l2 2h10v11H3z", false) },
            "roadmap" => new (string, bool)[] { ("M4,6 A2,2 0 1 0 8,6 A2,2 0 1 0 4,6 Z", false), ("M16,18 A2,2 0 1 0 20,18 A2,2 0 1 0 16,18 Z", false), ("M8 6h7a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h7", false) },
            "tasks" => new (string, bool)[] { ("M4.5,3 H19.5 Q21,3 21,4.5 V19.5 Q21,21 19.5,21 H4.5 Q3,21 3,19.5 V4.5 Q3,3 4.5,3 Z", false), ("m8 12 3 3 5-6", false) },
            "puzzle" => new (string, bool)[] { ("M4 9h3.5a2.5 2.5 0 1 1 5 0H16v3.5a2.5 2.5 0 1 1 0 5V21H4z", false), ("M16 9V4h4v8.5h-4", false) },
            _ => Array.Empty<(string, bool)>()
        };
        foreach (var (data, filled) in parts)
        {
            var path = new Path { Data = Geometry.Parse(data), StrokeThickness = 1.75 };
            if (foreground == null)
            {
                path.SetResourceReference(Shape.StrokeProperty, "Brush.SidebarText");
                if (filled) path.SetResourceReference(Shape.FillProperty, "Brush.SidebarText");
            }
            else
            {
                path.Stroke = foreground;
                if (filled) path.Fill = foreground;
            }
            canvas.Children.Add(path);
        }
        return new Viewbox { Width = size, Height = size, Child = canvas, IsHitTestVisible = false };
    }
}
