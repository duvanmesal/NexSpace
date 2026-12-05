namespace NexSpace.Domain;

/// <summary>Collapsed height is presentation only; never overwrite the expanded size.</summary>
public static class ContainerGeometry
{
    public const int CollapsedHeight = 60;   // header-only floating card; includes the borderless frame's residual top band
    public const int MinimumWidth = 320;
    public const int MinimumExpandedHeight = 220;
    public const int MaximumDimension = 16384;
    /// <summary>Default logical size (DIP) every container of the same kind starts with; the host scales it per monitor.</summary>
    public const int StandardWidth = 386;
    public const int StandardHeight = 272;
    public static ContainerPlacement Normalize(ContainerPlacement placement) => placement with
    {
        Width = Math.Clamp(placement.Width, MinimumWidth, MaximumDimension),
        Height = Math.Clamp(placement.Height, MinimumExpandedHeight, MaximumDimension)
    };
    public static int VisibleHeight(bool collapsed, int expandedHeight) => collapsed ? CollapsedHeight : Math.Max(MinimumExpandedHeight, expandedHeight);
    public static int PersistedHeight(bool collapsed, int visibleHeight, int previousExpandedHeight) => collapsed ? previousExpandedHeight : visibleHeight;
}
