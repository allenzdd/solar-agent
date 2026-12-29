"""Read-only ECS check. No upload, publication or restart."""
from cloud_workbench import workbench

if __name__ == '__main__':
    with workbench():
        pass
