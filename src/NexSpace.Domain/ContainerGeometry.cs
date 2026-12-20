namespace NexSpace.Domain;

/// <summary>Collapsed height is presentation only; never overwrite the expanded size.</summary>
public static class ContainerGeometry
{
    public const int CollapsedHeight = 60;   // header-only floating card; includes the borderless frame's residual top band
    /// <remarks>ADR-032: the smallest container is 3 × 2 cells of the grid (compact cells: 248 × 160 DIP).</remarks>
    public const int MinimumWidth = 240;
    public const int MinimumExpandedHeight = 150;
    public const int MaximumDimension = 16384;
    /// <summary>Default logical size (DIP) every container of the same kind starts with; the host scales it per monitor.</summary>
    /// <remarks>Liquid Glass 3.2: 400 × 288 holds two rows of 80 px plus the pager with 84 px columns.</remarks>
    public const int StandardWidth = 400;
    public const int StandardHeight = 288;
    public static ContainerPlacement Normalize(ContainerPlacement placement) => placement with
    {
        Width = Math.Clamp(placement.Width, MinimumWidth, MaximumDimension),
        Height = Math.Clamp(placement.Height, MinimumExpandedHeight, MaximumDimension)
    };
    public static int VisibleHeight(bool collapsed, int expandedHeight) => collapsed ? CollapsedHeight : Math.Max(MinimumExpandedHeight, expandedHeight);
    public static int PersistedHeight(bool collapsed, int visibleHeight, int previousExpandedHeight) => collapsed ? previousExpandedHeight : visibleHeight;
}
